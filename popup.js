const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/1mFPr8_Q3AJ6alXSB00MXkr2jI_apnw6P33-yODiPLDU/export?format=csv";

const select = document.getElementById("promptSelect");
const button = document.getElementById("launchBtn");

(async () => {
  const res = await fetch(SHEET_CSV_URL);
  const text = await res.text();

  const lines = text.trim().split("\n");
  for (const line of lines.slice(1)) {
    const [title, docId] = line.split(",");
    if (title && docId) {
      const opt = document.createElement("option");
      opt.value = docId.trim();
      opt.textContent = title.trim();
      select.appendChild(opt);
    }
  }
})();

button.addEventListener("click", async () => {
  const docId = select.value;
  if (!docId) return;
  chrome.runtime.sendMessage({ action: "launchPrompt", docId });
});
