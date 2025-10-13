chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "launchPrompt" && msg.docId) {
        launchPrompt(msg.docId);
    }
});

async function launchPrompt(docId) {
    const chatUrl = "https://chatgpt.com/";

    try {
        // 1️⃣ Fetch Google Doc text in parallel (start now)
        const textPromise = fetch(`https://docs.google.com/document/d/${docId}/export?format=txt`)
            .then(r => r.text());

        // 2️⃣ Open ChatGPT immediately
        const tab = await chrome.tabs.create({ url: chatUrl, active: true });

        // 3️⃣ Inject overlay *right away* before ChatGPT finishes loading
        await new Promise(r => setTimeout(r, 500)); // tiny delay to allow DOM init
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
                if (document.querySelector("#ai-prompt-loader")) return;
                const overlay = document.createElement("div");
                overlay.id = "ai-prompt-loader";
                Object.assign(overlay.style, {
                    position: "fixed",
                    inset: "0",
                    width: "100vw",
                    height: "100vh",
                    background: "rgba(0,0,0,0.6)",
                    color: "#fff",
                    fontSize: "1.4rem",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    zIndex: "999999",
                    backdropFilter: "blur(4px)",
                    transition: "opacity 0.5s ease",
                });
                overlay.textContent = "⚙️ Loading your custom GPT...";
                document.body.appendChild(overlay);
            }
        });

        // 4️⃣ Wait for Google Doc text to finish loading
        const text = await textPromise;

        // 5️⃣ Wait for ChatGPT DOM to become ready
        await new Promise(r => setTimeout(r, 5000));

        // 6️⃣ Run main prompt logic asynchronously
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: (prompt) => {
                setTimeout(async () => {
                    const overlay = document.querySelector("#ai-prompt-loader");
                    const updateOverlay = msg => overlay && (overlay.textContent = msg);

                    const trySend = async () => {
                        const editor = document.querySelector("div.ProseMirror");
                        const sendBtn = document.querySelector("#composer-submit-button") ||
                            document.querySelector('button[data-testid="send-button"]');

                        if (editor) {
                            editor.focus();
                            document.execCommand("selectAll", false, null);
                            document.execCommand("insertText", false, prompt);
                        }

                        await new Promise(r => setTimeout(r, 300));

                        const hasText = editor && editor.innerText.trim().length > 0;

                        if (hasText && sendBtn) {
                            sendBtn.click();
                            return true;
                        }
                        return false;
                    };

                    let sent = false;
                    for (let i = 0; i < 10; i++) {
                        const success = await trySend();
                        if (success) { sent = true; break; }
                        await new Promise(r => setTimeout(r, 1000));
                    }

                    updateOverlay(sent ? "✅ Your customized GPT session is ready" : "⚠️ Couldn’t send prompt.");
                    await new Promise(r => setTimeout(r, 1000));
                    overlay.style.opacity = "0";
                    await new Promise(r => setTimeout(r, 600));
                    overlay.remove();
                }, 100);
            },
            args: [text]
        });

    } catch (err) {
        console.error("Error running AI Prompt Launcher:", err);
        alert("Failed to fetch or send the prompt.");
    }
}
