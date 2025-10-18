// Background service worker for AI Prompt Launcher
'use strict';

// ==================== Constants ====================
const CONSTANTS = {
    CHAT_URL: 'https://chatgpt.com/',
    CHATGPT_LOAD_DELAY: 3000,
    MAX_RETRY_ATTEMPTS: 3,
    MESSAGE_TIMEOUT: 10000
};

// ==================== Error Handling ====================
class ExtensionError extends Error {
    constructor(message, code = 'UNKNOWN_ERROR') {
        super(message);
        this.name = 'ExtensionError';
        this.code = code;
    }
}

function logError(error, context = '') {
    const timestamp = new Date().toISOString();
    console.error(`[AI Prompt Launcher] ${timestamp} - ${context}:`, error);
    
    // Store error for debugging
    chrome.storage.local.get(['errorLog'], (result) => {
        const errorLog = result.errorLog || [];
        errorLog.push({
            timestamp,
            context,
            error: error.message || error,
            stack: error.stack
        });
        
        // Keep only last 50 errors
        if (errorLog.length > 50) {
            errorLog.splice(0, errorLog.length - 50);
        }
        
        chrome.storage.local.set({ errorLog });
    });
}

// ==================== Utility Functions ====================
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function safeTabOperation(operation, tabId, context = '') {
    try {
        const tab = await chrome.tabs.get(tabId);
        if (!tab) {
            throw new ExtensionError(`Tab ${tabId} not found`, 'TAB_NOT_FOUND');
        }
        return await operation(tab);
    } catch (error) {
        if (error.code === 'TAB_NOT_FOUND') {
            logError(error, `${context} - Tab operation failed`);
            return null;
        }
        throw error;
    }
}

async function retryOperation(operation, maxAttempts = CONSTANTS.MAX_RETRY_ATTEMPTS, delay = 1000) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await operation();
        } catch (error) {
            if (attempt === maxAttempts) {
                throw error;
            }
            await sleep(delay * attempt);
        }
    }
}

function isValidTabUrl(url) {
    if (!url) return false;
    
    // Block these URL schemes where content scripts cannot run
    const blockedSchemes = [
        'chrome://',
        'chrome-extension://',
        'about:',
        'edge://',
        'opera://',
        'vivaldi://',
        'brave://',
        'data:',
        'file://',
        'view-source:',
        'chrome-search://',
        'chrome-devtools://'
    ];
    
    return !blockedSchemes.some(scheme => url.startsWith(scheme));
}

// ==================== Fallback Tab Tracking ====================
let fallbackTabId = null;

// Listen for tab removal to clean up fallback tab ID
chrome.tabs.onRemoved.addListener((tabId) => {
    if (tabId === fallbackTabId) {
        console.log('[AI Prompt Launcher] Fallback tab was closed');
        fallbackTabId = null;
    }
});

// ==================== Extension Icon Click Handler ====================
chrome.action.onClicked.addListener(async (tab) => {
    try {
        console.log('[AI Prompt Launcher] Extension icon clicked on:', tab.url);
        
        // Check if we can access this URL
        if (!isValidTabUrl(tab.url)) {
            console.log('[AI Prompt Launcher] Invalid URL detected, opening fallback');
            
            let targetTabId;
            
            // Check if current tab is a new tab (empty or chrome new tab page)
            const isNewTab = !tab.url || 
                           tab.url === 'about:blank' || 
                           tab.url === 'chrome://newtab/' || 
                           tab.url.startsWith('chrome://newtab') ||
                           tab.url.startsWith('edge://newtab') ||
                           tab.url.startsWith('about:newtab');
            
            if (isNewTab) {
                // Navigate current tab to Google instead of creating new tab
                console.log('[AI Prompt Launcher] Current tab is new tab, navigating to Google');
                await chrome.tabs.update(tab.id, { url: 'https://www.google.com/' });
                targetTabId = tab.id;
                fallbackTabId = null; // No fallback tab to close since we're reusing current tab
            } else {
                // Create a new tab with Google
                console.log('[AI Prompt Launcher] Creating new tab with Google');
                const newTab = await chrome.tabs.create({ 
                    url: 'https://www.google.com/', 
                    active: true 
                });
                targetTabId = newTab.id;
                fallbackTabId = newTab.id; // Store for later cleanup
            }
            
            // Wait for the page to load
            await sleep(2000);
            
            // Automatically open the extension on the tab
            try {
                await chrome.tabs.sendMessage(targetTabId, { action: 'showPopup' });
            } catch (messageError) {
                // Content script might not be ready, try injecting
                try {
                    await chrome.scripting.executeScript({
                        target: { tabId: targetTabId },
                        files: ['content.js']
                    });
                    
                    await sleep(500);
                    await chrome.tabs.sendMessage(targetTabId, { action: 'showPopup' });
                } catch (injectionError) {
                    logError(injectionError, 'Fallback tab content script injection');
                }
            }
            
            return;
        }
        
        // Try to send message to content script
        try {
            await chrome.tabs.sendMessage(tab.id, { action: 'togglePopup' });
        } catch (messageError) {
            // Content script not ready - try to inject it
            console.log('[AI Prompt Launcher] Content script not ready, injecting...');
            
            try {
                await chrome.scripting.executeScript({
                    target: { tabId: tab.id },
                    files: ['content.js']
                });
                
                await sleep(500);
                await chrome.tabs.sendMessage(tab.id, { action: 'showPopup' });
            } catch (injectionError) {
                // Log only if it's not a known restriction error
                if (!injectionError.message?.includes('Cannot access') && 
                    !injectionError.message?.includes('restricted')) {
                    logError(injectionError, 'Content script injection');
                }
                await showNotification('AI Prompt Launcher', 'Cannot activate extension on this page.');
            }
        }
    } catch (error) {
        await showNotification('AI Prompt Launcher', 'An error occurred. Please try again.');
    }
});

// ==================== Notification Helper ====================
async function showNotification(title, message, type = 'basic') {
    try {
        await chrome.notifications.create({
            type,
            iconUrl: 'icon48.png',
            title,
            message
        });
    } catch (error) {
        logError(error, 'Show notification');
    }
}

// ==================== Message Handler ====================
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const handlers = {
        launchPrompt: () => {
            // Handle async operation without blocking the response
            (async () => {
                try {
                    await launchPrompt(msg.docId);
                } catch (error) {
                    logError(error, 'Launch prompt');
                }
            })();
            sendResponse({ success: true });
            return false; // Synchronous response
        },
        newChatWithContext: () => {
            // Handle async operation without blocking the response
            (async () => {
                try {
                    // Use sender.tab.id instead of querying for active tab
                    if (sender.tab && sender.tab.id) {
                        await newChatWithContext(sender.tab.id, msg.closeOriginal);
                    } else {
                        logError(new ExtensionError('No tab information available', 'NO_TAB_INFO'), 'New chat with context');
                    }
                } catch (error) {
                    logError(error, 'New chat with context');
                }
            })();
            sendResponse({ success: true });
            return false; // Synchronous response
        },
        getSheetId: () => {
            chrome.storage.sync.get(['sheetId'], (result) => {
                if (chrome.runtime.lastError) {
                    logError(chrome.runtime.lastError, 'Get sheet ID');
                    sendResponse({ success: false, error: chrome.runtime.lastError.message });
                } else {
                    sendResponse({ success: true, sheetId: result.sheetId });
                }
            });
            return true; // Async response
        },
        setSheetId: () => {
            chrome.storage.sync.set({ sheetId: msg.sheetId }, () => {
                if (chrome.runtime.lastError) {
                    logError(chrome.runtime.lastError, 'Set sheet ID');
                    sendResponse({ success: false, error: chrome.runtime.lastError.message });
                } else {
                    sendResponse({ success: true });
                }
            });
            return true; // Async response
        },
        getChatNamingSetting: () => {
            chrome.storage.sync.get(['chatNamingEnabled'], (result) => {
                if (chrome.runtime.lastError) {
                    logError(chrome.runtime.lastError, 'Get chat naming setting');
                    sendResponse({ success: false, error: chrome.runtime.lastError.message });
                } else {
                    sendResponse({ success: true, enabled: result.chatNamingEnabled === true });
                }
            });
            return true; // Async response
        },
        setChatNamingSetting: () => {
            chrome.storage.sync.set({ chatNamingEnabled: msg.enabled }, () => {
                if (chrome.runtime.lastError) {
                    logError(chrome.runtime.lastError, 'Set chat naming setting');
                    sendResponse({ success: false, error: chrome.runtime.lastError.message });
                } else {
                    sendResponse({ success: true });
                }
            });
            return true; // Async response
        },
        nameChat: () => {
            // Handle async operation without blocking the response
            (async () => {
                try {
                    await nameChat(msg.tabId, msg.chatName);
                } catch (error) {
                    logError(error, 'Name chat');
                }
            })();
            sendResponse({ success: true });
            return false; // Synchronous response
        }
    };

    const handler = handlers[msg.action];
    if (handler) {
        return handler();
    }
    
    logError(new ExtensionError(`Unknown action: ${msg.action}`, 'UNKNOWN_ACTION'), 'Message handler');
    sendResponse({ success: false, error: 'Unknown action' });
    return false;
});

// ==================== Launch Prompt Function ====================
async function launchPrompt(docId) {
    if (!docId || typeof docId !== 'string') {
        throw new ExtensionError('Invalid document ID provided', 'INVALID_DOC_ID');
    }

    let chatTabId = null;
    const storedFallbackTabId = fallbackTabId;
    
    try {
        // Fetch document text first
        const text = await fetchDocumentText(docId);
        
        // Open ChatGPT
        const tab = await chrome.tabs.create({ url: CONSTANTS.CHAT_URL, active: true });
        chatTabId = tab.id;

        // Wait for ChatGPT to load and show loading overlay
        await sleep(1500);
        
        // Show loading overlay with retry logic
        await retryOperation(async () => {
            await showOverlay(chatTabId, 'ai-prompt-loader', '⚙️ Loading your custom GPT...');
        }, 3, 500);

        // Wait for ChatGPT to fully load
        await sleep(CONSTANTS.CHATGPT_LOAD_DELAY);

        // Send prompt to ChatGPT with retry logic
        await retryOperation(async () => {
            await sendPromptToChatGPT(chatTabId, text);
        }, 3, 1000);

        // Check if chat naming is enabled and prompt for naming
        await checkAndPromptForChatNaming(chatTabId);

        // Close the fallback tab if it exists
        if (storedFallbackTabId !== null) {
            try {
                await chrome.tabs.get(storedFallbackTabId);
                await chrome.tabs.remove(storedFallbackTabId);
                console.log('[AI Prompt Launcher] Closed fallback tab');
                fallbackTabId = null;
            } catch (error) {
                // Tab might already be closed, ignore error
                console.log('[AI Prompt Launcher] Fallback tab already closed or not found');
            }
        }

    } catch (error) {
        // Show notification for error
        await showNotification('AI Prompt Launcher', 'Failed to launch prompt. Please try again.');
        
        throw error;
    }
}

async function fetchDocumentText(docId) {
    try {
        const response = await fetch(`https://docs.google.com/document/d/${docId}/export?format=txt`);
        
        if (!response.ok) {
            throw new ExtensionError(`Failed to fetch document: ${response.status} ${response.statusText}`, 'DOCUMENT_FETCH_FAILED');
        }
        
        const text = await response.text();
        
        if (!text || text.trim().length === 0) {
            throw new ExtensionError('Document is empty', 'EMPTY_DOCUMENT');
        }
        
        return text;
    } catch (error) {
        if (error instanceof ExtensionError) {
            throw error;
        }
        throw new ExtensionError(`Failed to fetch document: ${error.message}`, 'DOCUMENT_FETCH_ERROR');
    }
}


async function sendPromptToChatGPT(tabId, prompt) {
    try {
        // Verify tab still exists
        await chrome.tabs.get(tabId);
        
        await chrome.scripting.executeScript({
            target: { tabId },
            func: async (promptText) => {
                const overlay = document.querySelector('#ai-prompt-loader');
                const updateOverlay = msg => overlay && (overlay.textContent = msg);

                const trySend = async () => {
                    const editor = document.querySelector('div.ProseMirror');
                    const sendBtn = document.querySelector('#composer-submit-button') ||
                        document.querySelector('button[data-testid="send-button"]');

                    if (editor) {
                        editor.focus();
                        document.execCommand('selectAll', false, null);
                        document.execCommand('insertText', false, promptText);
                    }

                    await new Promise(r => setTimeout(r, 300));

                    if (editor && editor.innerText.trim().length > 0 && sendBtn) {
                        sendBtn.click();
                        return true;
                    }
                    return false;
                };

                let sent = false;
                for (let i = 0; i < 15; i++) {
                    if (await trySend()) {
                        sent = true;
                        break;
                    }
                    await new Promise(r => setTimeout(r, 1000));
                }

                updateOverlay(sent ? '✅ Your customized GPT session is ready' : '⚠️ Couldn\'t send prompt');
                await new Promise(r => setTimeout(r, 1000));
                if (overlay) {
                    overlay.style.opacity = '0';
                    await new Promise(r => setTimeout(r, 600));
                    overlay.remove();
                }
            },
            args: [prompt]
        });
    } catch (error) {
        if (error.message.includes('Frame with ID 0 was removed') || 
            error.message.includes('No tab with id')) {
            // Tab was closed or frame was removed, this is expected behavior
            return;
        }
        logError(error, 'Send prompt to ChatGPT');
        throw new ExtensionError('Failed to send prompt to ChatGPT', 'PROMPT_SEND_FAILED');
    }
}

// ==================== ChatGPT State Detection ====================
async function isChatGPTThinkingOrOutputting(tabId) {
    try {
        const result = await chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
                // Check for the most reliable indicators that ChatGPT is actively generating
                // Optimized: fewer queries and early returns
                
                // 1. Stop button (most reliable indicator)
                const stopButton = document.querySelector('button[data-testid="stop-button"]');
                if (stopButton && stopButton.offsetParent !== null) {
                    return true;
                }
                
                // 2. Check send button state
                const sendButton = document.querySelector('#composer-submit-button, button[data-testid="send-button"]');
                if (sendButton && sendButton.disabled) {
                    const editor = document.querySelector('div.ProseMirror');
                    if (!editor || editor.innerText.trim().length > 0) {
                        return true;
                    }
                }
                
                // 3. Check for visible loading spinner
                const loadingSpinner = document.querySelector('[data-testid="loading-spinner"]');
                if (loadingSpinner && loadingSpinner.offsetParent !== null) {
                    return true;
                }
                
                // 4. Check last assistant message for streaming cursor (only if other checks failed)
                const assistantMessages = document.querySelectorAll('[data-message-author-role="assistant"]');
                if (assistantMessages.length > 0) {
                    const lastMessage = assistantMessages[assistantMessages.length - 1];
                    const text = lastMessage.innerText;
                    
                    // Quick check for streaming indicators
                    if (text && (text.endsWith('▋') || text.endsWith('█'))) {
                        return true;
                    }
                }
                
                return false;
            }
        });
        
        return result[0].result;
    } catch (error) {
        return false; // Assume not thinking if we can't check
    }
}

async function waitForChatGPTToFinish(tabId, maxWaitTime = 30000) {
    const startTime = Date.now();
    const checkInterval = 1000; // Check every second
    let lastUpdateTime = startTime;
    
    while (Date.now() - startTime < maxWaitTime) {
        const isThinking = await isChatGPTThinkingOrOutputting(tabId);
        if (!isThinking) {
            return true;
        }
        
        const elapsed = Date.now() - startTime;
        const elapsedSeconds = Math.floor(elapsed / 1000);
        
        // Update the waiting message every 5 seconds to show progress
        if (Date.now() - lastUpdateTime >= 5000) {
            try {
                await chrome.scripting.executeScript({
                    target: { tabId },
                    func: (seconds) => {
                        const overlay = document.querySelector('#waiting-loader');
                        if (overlay) {
                            overlay.textContent = `⏳ Waiting for ChatGPT to finish responding... (${seconds}s)`;
                        }
                    },
                    args: [elapsedSeconds]
                });
                lastUpdateTime = Date.now();
            } catch (error) {
            }
        }
        
        await sleep(checkInterval);
    }
    
    return false;
}

// ==================== Context Transfer Function ====================
async function newChatWithContext(originalTabId, closeOriginal = false) {
    let newTabId = null;
    
    try {
        // Verify original tab still exists and is accessible
        let tab;
        try {
            tab = await chrome.tabs.get(originalTabId);
        } catch (error) {
            logError(error, 'Context transfer - tab not found');
            return;
        }

        // Check if we're on a ChatGPT page
        if (!tab.url || !tab.url.includes('chatgpt.com')) {
            await showNotification('AI Prompt Launcher', 'Please navigate to a ChatGPT conversation page to use context transfer.');
            return;
        }
        
        // Check if the URL is valid for script injection
        if (!isValidTabUrl(tab.url)) {
            await showNotification('AI Prompt Launcher', 'Cannot access this page for context transfer.');
            return;
        }

        // Check if ChatGPT is currently thinking or outputting
        const isThinking = await isChatGPTThinkingOrOutputting(originalTabId);
        if (isThinking) {
            
            // Show waiting message to user
            await showOverlay(originalTabId, 'waiting-loader', '⏳ Waiting for ChatGPT to finish responding...');
            
            // Wait for ChatGPT to finish
            const finished = await waitForChatGPTToFinish(originalTabId);
            
            // Remove waiting overlay
            try {
                await chrome.scripting.executeScript({
                    target: { tabId: originalTabId },
                    func: () => {
                        const overlay = document.querySelector('#waiting-loader');
                        if (overlay) {
                            overlay.remove();
                        }
                    }
                });
            } catch (error) {
            }
            
            if (!finished) {
                await showNotification('AI Prompt Launcher', 'ChatGPT is taking too long to respond. Context transfer cancelled.');
                return;
            }
        }

        // Extract messages
        const messages = await extractMessagesFromTab(originalTabId);
        
        if (!messages || messages.length === 0) {
            await showNotification('AI Prompt Launcher', 'No messages found in the current chat. Please ensure you\'re on a ChatGPT conversation page.');
            return;
        }

        // Create new tab
        const newTab = await chrome.tabs.create({ url: CONSTANTS.CHAT_URL, active: true });
        newTabId = newTab.id;
        
        // Wait for ChatGPT to load
        await sleep(1500);
        
        // Show loading overlay with retry logic
        await retryOperation(async () => {
            await showOverlay(newTabId, 'context-transfer-loader', '🔄 Transferring context to new chat...');
        }, 3, 500);

        // Wait for ChatGPT to fully load
        await sleep(CONSTANTS.CHATGPT_LOAD_DELAY);

        // Send context to ChatGPT with retry logic
        await retryOperation(async () => {
            await sendContextToChatGPT(newTabId, messages);
        }, 3, 1000);

        // Check if chat naming is enabled and prompt for naming
        await checkAndPromptForChatNaming(newTabId);

        // Close original tab if requested
        if (closeOriginal) {
            await sleep(1000);
            try {
                await chrome.tabs.get(originalTabId);
                await chrome.tabs.remove(originalTabId);
            } catch (error) {
            }
        }

    } catch (error) {
        await showNotification('AI Prompt Launcher Error', 'Failed to transfer context. Please try again.');
        throw error;
    }
}

async function extractMessagesFromTab(tabId) {
    try {
        const result = await chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
                const messages = [];
                const messageElements = document.querySelectorAll('[data-message-author-role="user"], [data-message-author-role="assistant"]');
                
                messageElements.forEach((element) => {
                    const role = element.getAttribute('data-message-author-role');
                    const text = element.innerText.trim();
                    
                    if (text && text.length > 0) {
                        messages.push({ role, content: text });
                    }
                });
                
                return messages;
            }
        });

        return result[0].result;
    } catch (error) {
        logError(error, 'Extract messages from tab');
        throw new ExtensionError('Failed to extract messages from tab', 'MESSAGE_EXTRACTION_FAILED');
    }
}

async function sendContextToChatGPT(tabId, messages) {
    try {
        // Verify tab still exists
        await chrome.tabs.get(tabId);
        
        await chrome.scripting.executeScript({
            target: { tabId },
            func: async (messagesData) => {
                const overlay = document.querySelector('#context-transfer-loader');
                const updateOverlay = msg => overlay && (overlay.textContent = msg);
                
                // Format messages
                let contextMessage = '[CONTEXT FROM PREVIOUS CONVERSATION]\n\n';
                messagesData.forEach(msg => {
                    const prefix = msg.role === 'user' ? 'User: ' : 'Assistant: ';
                    contextMessage += `${prefix}${msg.content}\n\n`;
                });
                contextMessage += '[END CONTEXT - Please acknowledge you understand the context and are ready to continue.]';

                const trySend = async () => {
                    const editor = document.querySelector('div.ProseMirror');
                    const sendBtn = document.querySelector('#composer-submit-button') ||
                        document.querySelector('button[data-testid="send-button"]');

                    if (editor) {
                        editor.focus();
                        document.execCommand('selectAll', false, null);
                        document.execCommand('insertText', false, contextMessage);
                    }

                    await new Promise(r => setTimeout(r, 200));

                    if (editor && editor.innerText.trim().length > 0 && sendBtn) {
                        sendBtn.click();
                        return true;
                    }
                    return false;
                };

                let sent = false;
                for (let i = 0; i < 10; i++) {
                    if (await trySend()) {
                        sent = true;
                        break;
                    }
                    await new Promise(r => setTimeout(r, 500));
                }

                updateOverlay(sent ? '✅ Context transferred successfully!' : '⚠️ Failed to transfer context');
                await new Promise(r => setTimeout(r, 1000));
                if (overlay) {
                    overlay.style.opacity = '0';
                    await new Promise(r => setTimeout(r, 400));
                    overlay.remove();
                }
            },
            args: [messages]
        });
    } catch (error) {
        if (error.message.includes('Frame with ID 0 was removed') || 
            error.message.includes('No tab with id')) {
            // Tab was closed or frame was removed, this is expected behavior
            console.log('[AI Prompt Launcher] Tab closed or frame removed during context sending');
            return;
        }
        logError(error, 'Send context to ChatGPT');
        throw new ExtensionError('Failed to send context to ChatGPT', 'CONTEXT_SEND_FAILED');
    }
}

// ==================== Chat Naming Detection and Prompt ====================
async function checkAndPromptForChatNaming(tabId) {
    try {
        // Check if chat naming is enabled
        const storage = await chrome.storage.sync.get(['chatNamingEnabled']);
        const isEnabled = storage.chatNamingEnabled === true; // Default to false
        
        if (!isEnabled) {
            return;
        }

        // Wait a bit for the chat to be fully loaded
        await sleep(2000);
        
        // Show naming prompt overlay
        await showChatNamingPrompt(tabId);
    } catch (error) {
        logError(error, 'Check and prompt for chat naming');
    }
}

async function showChatNamingPrompt(tabId) {
    try {
        // Verify tab still exists
        await chrome.tabs.get(tabId);
        
        await chrome.scripting.executeScript({
            target: { tabId },
            func: (actualTabId) => {
                // Remove any existing naming prompt
                const existingPrompt = document.querySelector('#chat-naming-prompt');
                if (existingPrompt) {
                    existingPrompt.remove();
                }
                
                // Create the naming prompt overlay
                const overlay = document.createElement('div');
                overlay.id = 'chat-naming-prompt';
                Object.assign(overlay.style, {
                    position: 'fixed',
                    inset: '0',
                    width: '100vw',
                    height: '100vh',
                    background: 'rgba(0,0,0,0.8)',
                    color: '#fff',
                    fontSize: '1rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: '999999',
                    backdropFilter: 'blur(8px)',
                    transition: 'opacity 0.3s ease'
                });
                
                // Create the prompt content
                const promptContent = document.createElement('div');
                Object.assign(promptContent.style, {
                    background: 'linear-gradient(135deg, #1e1e1e, #2a2a2a)',
                    borderRadius: '16px',
                    padding: '24px',
                    maxWidth: '400px',
                    width: '90%',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    textAlign: 'center'
                });
                
                promptContent.innerHTML = `
                    <h3 style="margin: 0 0 16px 0; font-size: 1.2rem; color: #e3e3e3; font-weight: 600;">🏷️ Name Your Chat</h3>
                    <p style="margin: 0 0 20px 0; color: #aaa; font-size: 0.9rem; line-height: 1.4;">
                        Give your new ChatGPT conversation a meaningful name to help organize your sessions.
                    </p>
                    <input type="text" id="chat-name-input" placeholder="Enter chat name..." style="
                        width: 100%;
                        padding: 12px 16px;
                        border: 2px solid #444;
                        border-radius: 8px;
                        background: #2a2a2a;
                        color: #fff;
                        font-size: 1rem;
                        margin-bottom: 16px;
                        outline: none;
                        transition: border-color 0.2s ease;
                        box-sizing: border-box;
                    " />
                    <div style="display: flex; gap: 12px; justify-content: center;">
                        <button id="skip-naming-btn" style="
                            padding: 10px 20px;
                            border: 1px solid #555;
                            border-radius: 8px;
                            background: transparent;
                            color: #aaa;
                            font-size: 0.9rem;
                            cursor: pointer;
                            transition: all 0.2s ease;
                        ">Skip</button>
                        <button id="save-name-btn" style="
                            padding: 10px 20px;
                            border: none;
                            border-radius: 8px;
                            background: #10a37f;
                            color: #fff;
                            font-size: 0.9rem;
                            font-weight: 600;
                            cursor: pointer;
                            transition: background 0.2s ease;
                        ">Save Name</button>
                    </div>
                `;
                
                overlay.appendChild(promptContent);
                document.body.appendChild(overlay);
                
                // Focus the input field
                const inputField = document.getElementById('chat-name-input');
                setTimeout(() => inputField.focus(), 100);
                
                // Add event listeners
                const skipBtn = document.getElementById('skip-naming-btn');
                const saveBtn = document.getElementById('save-name-btn');
                
                const closePrompt = () => {
                    overlay.style.opacity = '0';
                    setTimeout(() => {
                        if (overlay.parentNode) {
                            overlay.parentNode.removeChild(overlay);
                        }
                    }, 300);
                };
                
                skipBtn.addEventListener('click', closePrompt);
                
                saveBtn.addEventListener('click', () => {
                    const chatName = inputField.value.trim();
                    if (chatName) {
                        // Send message to background script to name the chat
                        chrome.runtime.sendMessage({
                            action: 'nameChat',
                            tabId: actualTabId,
                            chatName: chatName
                        }, (response) => {
                            console.log('[AI Prompt Launcher] Chat naming response:', response);
                        });
                    }
                    closePrompt();
                });
                
                // Handle Enter key
                inputField.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        saveBtn.click();
                    } else if (e.key === 'Escape') {
                        skipBtn.click();
                    }
                });
                
                // Handle clicks outside the prompt
                overlay.addEventListener('click', (e) => {
                    if (e.target === overlay) {
                        skipBtn.click();
                    }
                });
                
                // Auto-focus and select any existing text
                inputField.addEventListener('focus', () => {
                    inputField.select();
                });
            },
            args: [tabId]
        });
    } catch (error) {
        if (error.message.includes('Frame with ID 0 was removed') || 
            error.message.includes('No tab with id')) {
            return;
        }
        logError(error, 'Show chat naming prompt');
    }
}

// ==================== Chat Naming Function ====================
async function nameChat(tabId, chatName) {
    try {
        // Verify tab still exists
        await chrome.tabs.get(tabId);
        
        await chrome.scripting.executeScript({
            target: { tabId },
            func: async (name) => {
                try {
                    // Simplified and optimized selector queries
                    const renameSelectors = [
                        '[data-testid="rename-button"]',
                        'button[aria-label*="ename"]',  // matches Rename or rename
                        'button[title*="ename"]',
                        'svg[data-testid="pencil"]',
                        'svg[data-testid="edit"]'
                    ];
                    
                    let renameButton = null;
                    for (const selector of renameSelectors) {
                        renameButton = document.querySelector(selector);
                        if (renameButton) {
                            // Get button parent if we found an SVG
                            if (renameButton.tagName === 'svg') {
                                renameButton = renameButton.closest('button');
                            }
                            break;
                        }
                    }

                    if (renameButton) {
                        renameButton.click();
                    } else {
                        // Try clicking title as fallback
                        const titleElement = document.querySelector('[data-testid="conversation-title"], h1');
                        if (titleElement) titleElement.click();
                    }
                    
                    await new Promise(r => setTimeout(r, 300));

                    // Look for input field with simplified selectors
                    const inputSelectors = [
                        'input[type="text"]',
                        'input[placeholder*="ame"]',  // matches name or Name
                        'input[placeholder*="itle"]'  // matches title or Title
                    ];
                    
                    let inputField = null;
                    for (const selector of inputSelectors) {
                        inputField = document.querySelector(selector);
                        if (inputField) break;
                    }

                    if (!inputField) {
                        inputField = document.querySelector('input');
                    }

                    if (inputField) {
                        // Set the name
                        inputField.focus();
                        inputField.select();
                        inputField.value = name;
                        inputField.dispatchEvent(new Event('input', { bubbles: true }));
                        inputField.dispatchEvent(new Event('change', { bubbles: true }));
                        
                        await new Promise(r => setTimeout(r, 150));
                        
                        // Find save button with simplified selectors
                        const saveSelectors = [
                            'button[type="submit"]',
                            'button[data-testid="save"]',
                            'button[aria-label*="ave"]',  // matches Save or save
                            'button svg[data-testid="check"]'
                        ];
                        
                        let saveButton = null;
                        for (const selector of saveSelectors) {
                            saveButton = document.querySelector(selector);
                            if (saveButton) {
                                if (saveButton.tagName === 'svg') {
                                    saveButton = saveButton.closest('button');
                                }
                                break;
                            }
                        }

                        if (saveButton) {
                            saveButton.click();
                        } else {
                            // Try Enter key as fallback
                            inputField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                        }
                        
                        return true;
                    }
                    return false;
                } catch (error) {
                    return false;
                }
            },
            args: [chatName]
        });
    } catch (error) {
        if (error.message.includes('Frame with ID 0 was removed') || 
            error.message.includes('No tab with id')) {
            return;
        }
        logError(error, 'Name chat');
        throw new ExtensionError('Failed to name chat', 'CHAT_NAMING_FAILED');
    }
}

// ==================== Overlay Helper ====================
async function showOverlay(tabId, overlayId, message) {
    try {
        // Verify tab still exists
        await chrome.tabs.get(tabId);
        
        await chrome.scripting.executeScript({
            target: { tabId },
            func: (id, msg) => {
                if (document.querySelector(`#${id}`)) return;
                
                const overlay = document.createElement('div');
                overlay.id = id;
                Object.assign(overlay.style, {
                    position: 'fixed',
                    inset: '0',
                    width: '100vw',
                    height: '100vh',
                    background: 'rgba(0,0,0,0.7)',
                    color: '#fff',
                    fontSize: '1.4rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: '999999',
                    backdropFilter: 'blur(6px)',
                    transition: 'opacity 0.5s ease'
                });
                overlay.textContent = msg;
                document.body.appendChild(overlay);
            },
            args: [overlayId, message]
        });
    } catch (error) {
        if (error.message.includes('Frame with ID 0 was removed') || 
            error.message.includes('No tab with id')) {
            // Tab was closed or frame was removed, this is expected behavior
            return;
        }
        logError(error, 'Show overlay');
        throw new ExtensionError('Failed to show overlay', 'OVERLAY_SHOW_FAILED');
    }
}
