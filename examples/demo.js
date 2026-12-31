// 見本集の中だけで使う: 高さを親の画面に伝え、保存を親の画面に頼む
{
  const tell = () => parent.postMessage({ height: Math.ceil(document.documentElement.getBoundingClientRect().height) }, "*");
  if (parent !== self) document.documentElement.style.overflowY = "hidden"; // 高さは親が合わせるので、縦の棒を出さない
  addEventListener("DOMContentLoaded", () => new ResizeObserver(tell).observe(document.documentElement));
  addEventListener("click", async (e) => {
    const link = e.target.closest?.("a[download]");
    if (!link || parent === self) return;
    e.preventDefault();
    parent.postMessage({ save: link.download, blob: await (await fetch(link.href)).blob() }, "*");
  });
}
