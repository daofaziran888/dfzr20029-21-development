export const $ = (id) => document.getElementById(id);
export function notify(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", error);
}
export async function api(path, data) {
  const response = await fetch(
    path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : `请求失败（${response.status}）`,
    );
  }
  return response.json();
}
export function action(element, event, fn, key) {
  // key 可选：提供时按业务键（如记录编号）各自防重，
  // 甲的请求在途不阻塞乙的提交，只拦截同一笔的重复点击。
  const busy = new Set();
  element.addEventListener(event, async (e) => {
    e.preventDefault();
    const k = key ? key() : "";
    if (busy.has(k)) return;
    busy.add(k);
    element.setAttribute("aria-busy", "true");
    try {
      await fn();
    } catch (err) {
      notify(err.message, true);
    } finally {
      busy.delete(k);
      if (!busy.size) element.removeAttribute("aria-busy");
    }
  });
}
export function list(items, render, empty) {
  const nodes = items.map((item) => {
    const article = document.createElement("article");
    render(article, item);
    return article;
  });
  $("items").replaceChildren(...(nodes.length ? nodes : [empty]));
}
