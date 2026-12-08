import { $, api, list, action, notify } from "./client.js";

// 当前值班员标识：本机持久化，办理归属与回执都按它核对
const handler = (() => {
  let id = localStorage.getItem("desk-handler");
  if (!id) {
    id = `值班员-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem("desk-handler", id);
  }
  return id;
})();
$("handler").textContent = handler;

let selected; // 当前打开的记录编号
let selectedRow; // 当前打开的记录快照
let lastReceipt; // 最近一张复核回执 { id, reviewed }
let refreshSeq = 0; // 清单刷新序号：只采纳最后一次发出的请求

const newRequestId = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function permissionFor(item) {
  // 未接手的值班员只读：表单锁定，只能查看回执，可经受控入口接手
  const mine = !item.owner || item.owner === handler;
  $("label").disabled = !mine;
  $("review-save").disabled = !mine;
  $("claim").hidden = mine;
  $("owner-hint").textContent = !item.owner
    ? "尚未认领，保存即接手办理"
    : mine
      ? `处理权：我（${item.owner}）`
      : `该笔由 ${item.owner} 办理中，您只读，可查看回执`;
}

function select(item) {
  selected = item.id;
  selectedRow = item;
  $("result").hidden = false;
  $("prediction").textContent =
    `${item.suggested || "证据不足，待人工复核"} · 样本相似度 ${Math.round(item.score * 100)}%`;
  $("example").textContent = item.example
    ? `相近样本：${item.example}`
    : "没有相同的文本特征";
  $("label").value = item.reviewed || item.suggested || "";
  permissionFor(item);
}

function renderItems(items) {
  list(
    items,
    (el, row) => {
      const text = document.createElement("p");
      text.textContent = row.text;
      const meta = document.createElement("small");
      meta.textContent = ` #${row.id} · ${
        row.owner
          ? row.owner === handler
            ? "我办理中"
            : `${row.owner} 办理中`
          : "未认领"
      }`;
      const open = document.createElement("button");
      open.className = "secondary";
      open.textContent = row.reviewed
        ? `查看复核 · ${row.reviewed}`
        : `复核 · ${row.suggested || "待判断"}`;
      open.onclick = () => select(row);
      el.append(text, meta, open);
      // 回执只挂在它所属的那一笔上，与通知里的编号、标签保持一致
      if (lastReceipt && row.id === lastReceipt.id) {
        const done = document.createElement("mark");
        done.textContent = `✓ 回执 #${lastReceipt.id} · ${lastReceipt.reviewed} 已完成`;
        el.append(done);
      }
    },
    "尚无反馈。",
  );
}

async function refresh() {
  const seq = ++refreshSeq;
  const data = await api("/api/triage/recent");
  if (seq !== refreshSeq) return data; // 已有更新的请求在途，丢弃过期响应
  if (!$("label").options.length)
    $("label").replaceChildren(
      new Option("请选择主题", ""),
      ...data.labels.map((t) => new Option(t, t)),
    );
  renderItems(data.items);
  // 刷新只同步当前打开记录的办理归属，绝不改写表单里正在编辑的值
  const open = data.items.find((row) => row.id === selected);
  if (open) {
    selectedRow = open;
    permissionFor(open);
  }
  return data;
}

async function sendReview(id, payload) {
  // 故障中断后按原号重试一次：同一请求号在服务端幂等，不会重复入账
  try {
    return await api(`/api/triage/${id}/review`, payload);
  } catch (err) {
    if (err instanceof TypeError)
      return api(`/api/triage/${id}/review`, payload);
    throw err;
  }
}

action($("form"), "submit", async () => {
  const before = selected;
  const item = await api("/api/triage/predict", { text: $("message").value });
  await refresh();
  // 等待期间用户已切到别的记录时，不抢夺办理现场，只告知新单编号
  if (selected === before) select(item);
  notify(`预测已保存 · #${item.id}`);
});

action(
  $("review"),
  "submit",
  async () => {
    // 提交瞬间锁定办理对象与内容：之后即使切到乙，本单仍归甲的原号
    const id = selected;
    const label = $("label").value;
    if (!id) throw new Error("请先选择要复核的反馈");
    if (!label) throw new Error("请选择确认的主题");
    let receipt;
    try {
      receipt = await sendReview(id, {
        label,
        handler,
        request_id: newRequestId(),
      });
    } catch (err) {
      await refresh().catch(() => {}); // 同步最新办理归属后再提示
      throw err;
    }
    lastReceipt = { id: receipt.id, reviewed: receipt.reviewed };
    let note = `复核回执 #${receipt.id} · ${receipt.reviewed} 已保存，后续判断将使用该样本`;
    try {
      await refresh();
    } catch {
      note += "（清单刷新失败，稍后自动重试）";
      setTimeout(() => refresh().catch(() => {}), 1000);
    }
    notify(note);
  },
  () => `review-${selected}`,
);

// 受控入口：接手人按记录原号认领补核；已被他人接手时服务端返回 409
$("claim").onclick = async () => {
  const id = selected;
  if (!id) return;
  try {
    const res = await api(`/api/triage/${id}/claim`, { handler });
    notify(`已接手 #${res.id} 的复核，可按原号补核`);
  } catch (err) {
    notify(err.message, true);
  }
  await refresh().catch(() => {});
};

refresh().catch((e) => notify(e.message, true));
