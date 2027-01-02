const buttons = document.querySelectorAll("#topics button");
const list = document.querySelectorAll("#lecture-list a");
for (const button of buttons) {
  button.addEventListener("click", () => {
    const topic = button.dataset.topic;
    for (const sibling of buttons) sibling.setAttribute("aria-pressed", String(sibling === button));
    for (const link of list) link.hidden = topic !== "alle" && topic !== link.dataset.topic;
  });
}
