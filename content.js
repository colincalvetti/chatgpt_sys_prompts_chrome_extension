// Content script for AI Prompt Launcher
'use strict';

// Prevent duplicate execution
if (window.aiPromptLauncherLoaded) {
    console.log('[AI Prompt Launcher] Already loaded, skipping');
} else {
    window.aiPromptLauncherLoaded = true;

    // ==================== State ====================
    let popupElement = null;
    let isPopupVisible = false;
    let promptsData = [];
    let selectedPrompt = null;
    let SHEET_CSV_URL = "";

    // ==================== Create and Inject Popup ====================
    function createPopup() {
        if (popupElement) return popupElement;

        // Create main container with VERY specific positioning
        popupElement = document.createElement('div');
        popupElement.id = 'ai-prompt-launcher-popup';
        
        // Force positioning at top-right with maximum specificity
        const style = popupElement.style;
        style.position = 'fixed';
        style.top = '20px';
        style.right = '20px';
        style.bottom = 'auto';
        style.left = 'auto';
        style.width = '320px';
        style.zIndex = '2147483647';
        style.display = 'none';
        
        popupElement.innerHTML = `
            <div id="popup-content" style="
                background: radial-gradient(circle at top left, #1e1e1e, #121212);
                border-radius: 12px;
                padding: 12px;
                box-shadow: 0 4px 20px rgba(0, 0, 0, 0.4);
                border: 1px solid rgba(255, 255, 255, 0.12);
                backdrop-filter: blur(12px);
                color: #fff;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Helvetica Neue', Arial, sans-serif;
                font-size: 13px;
                max-height: 85vh;
                overflow-y: auto;
            ">
                <div id="statusMessage" style="display: none; margin-bottom: 8px; padding: 6px; border-radius: 6px; font-size: 0.8rem; text-align: center;"></div>
                
                <input type="text" id="sheetIdInput" placeholder="Google Sheet ID" style="
                    width: 100%;
                    border-radius: 8px;
                    border: none;
                    outline: none;
                    font-size: 0.85rem;
                    padding: 6px 8px;
                    margin-top: 0;
                    background: #2a2a2a;
                    color: #fff;
                    font-family: inherit;
                    box-sizing: border-box;
                " />
                <button id="saveSheetIdBtn" style="
                    width: 100%;
                    border-radius: 8px;
                    border: none;
                    outline: none;
                    font-size: 0.85rem;
                    padding: 6px 8px;
                    margin-top: 6px;
                    background: #10a37f;
                    color: #fff;
                    font-weight: 600;
                    cursor: pointer;
                    font-family: inherit;
                    box-sizing: border-box;
                ">Save Sheet ID</button>
                
                <div style="height: 1px; background: rgba(255, 255, 255, 0.12); margin: 10px 0;"></div>
                
                <h3 style="margin: 0 0 6px 0; font-size: 1rem; font-weight: 600; color: #e3e3e3; letter-spacing: 0.3px;">🚀 Launch a Prompt</h3>
                <input type="text" id="searchInput" placeholder="Search prompts..." style="
                    width: 100%;
                    border-radius: 8px;
                    border: none;
                    outline: none;
                    font-size: 0.85rem;
                    padding: 6px 8px;
                    margin-top: 0;
                    background: #2a2a2a;
                    color: #fff;
                    margin-bottom: 6px;
                    font-family: inherit;
                    box-sizing: border-box;
                " />
                <div id="treeContainer" style="
                    margin: 6px 0;
                    background: #2a2a2a;
                    border-radius: 8px;
                    max-height: 120px;
                    overflow-y: auto;
                    text-align: left;
                ">
                    <div style="padding: 15px; text-align: center; color: #aaa; font-size: 0.85rem;">Load a Google Sheet to begin</div>
                </div>
                <button id="launchBtn" style="
                    width: 100%;
                    border-radius: 8px;
                    border: none;
                    outline: none;
                    font-size: 0.85rem;
                    padding: 6px 8px;
                    margin-top: 6px;
                    background: #10a37f;
                    color: #fff;
                    font-weight: 600;
                    cursor: pointer;
                    font-family: inherit;
                    box-sizing: border-box;
                ">Launch</button>
                
                <div style="height: 1px; background: rgba(255, 255, 255, 0.12); margin: 10px 0;"></div>
                
                <h3 style="margin: 0 0 6px 0; font-size: 1rem; font-weight: 600; color: #e3e3e3; letter-spacing: 0.3px;">🔄 Context Transfer</h3>
                <button id="newChatBtn" style="
                    width: 100%;
                    border-radius: 8px;
                    border: none;
                    outline: none;
                    font-size: 0.85rem;
                    padding: 6px 8px;
                    margin-top: 0;
                    background: #7c3aed;
                    color: #fff;
                    font-weight: 600;
                    cursor: pointer;
                    font-family: inherit;
                    box-sizing: border-box;
                ">New Chat with Context</button>
                <div style="display: flex; align-items: center; justify-content: center; margin-top: 6px; font-size: 0.8rem;">
                    <input type="checkbox" id="closeOriginalCheckbox" checked style="
                        appearance: none;
                        width: 14px;
                        height: 14px;
                        background: #2a2a2a;
                        border: 2px solid #555;
                        border-radius: 3px;
                        cursor: pointer;
                        position: relative;
                        flex-shrink: 0;
                        margin: 0 5px 0 0;
                    ">
                    <label for="closeOriginalCheckbox" style="cursor: pointer; white-space: nowrap;">Close original tab</label>
                </div>
                
                <div style="height: 1px; background: rgba(255, 255, 255, 0.12); margin: 10px 0;"></div>
                
                <h3 style="margin: 0 0 6px 0; font-size: 1rem; font-weight: 600; color: #e3e3e3; letter-spacing: 0.3px;">⚙️ Settings</h3>
                <div style="display: flex; align-items: center; justify-content: center; margin-top: 0; font-size: 0.8rem;">
                    <input type="checkbox" id="chatNamingCheckbox" style="
                        appearance: none;
                        width: 14px;
                        height: 14px;
                        background: #2a2a2a;
                        border: 2px solid #555;
                        border-radius: 3px;
                        cursor: pointer;
                        position: relative;
                        flex-shrink: 0;
                        margin: 0 5px 0 0;
                    ">
                    <label for="chatNamingCheckbox" style="cursor: pointer; white-space: nowrap;">Enable chat naming</label>
                </div>
                
                <div style="margin-top: 10px; font-size: 0.7rem; color: #aaa; opacity: 0.7; text-align: center;">AI Prompt Launcher</div>
            </div>
        `;

        document.body.appendChild(popupElement);
        
        // Add checkbox styling
        const style2 = document.createElement('style');
        style2.textContent = `
            #ai-prompt-launcher-popup input[type="checkbox"]:checked {
                background: #10a37f !important;
                border-color: #10a37f !important;
            }
            #ai-prompt-launcher-popup input[type="checkbox"]:checked::after {
                content: "✓";
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                color: white;
                font-size: 12px;
                font-weight: bold;
            }
            #ai-prompt-launcher-popup .tree-item {
                padding: 6px 10px;
                cursor: pointer;
                transition: background 0.15s ease;
                user-select: none;
                font-size: 0.85rem;
            }
            #ai-prompt-launcher-popup .tree-item:hover {
                background: rgba(255, 255, 255, 0.05);
            }
            #ai-prompt-launcher-popup .tree-item.selected {
                background: #10a37f;
            }
            #ai-prompt-launcher-popup .tree-category {
                padding: 6px 10px;
                cursor: pointer;
                font-weight: 600;
                display: flex;
                align-items: center;
                justify-content: space-between;
                transition: background 0.15s ease;
                user-select: none;
                font-size: 0.85rem;
            }
            #ai-prompt-launcher-popup .tree-category:hover {
                background: rgba(255, 255, 255, 0.05);
            }
            #ai-prompt-launcher-popup .arrow {
                transition: transform 0.2s ease;
                font-size: 0.8rem;
            }
            #ai-prompt-launcher-popup .arrow.expanded {
                transform: rotate(90deg);
            }
            #ai-prompt-launcher-popup #statusMessage.success {
                background: rgba(81, 207, 102, 0.2);
                color: #51cf66;
            }
            #ai-prompt-launcher-popup #statusMessage.error {
                background: rgba(255, 107, 107, 0.2);
                color: #ff6b6b;
            }
        `;
        document.head.appendChild(style2);

        setupEventListeners();
        loadSavedData();
        
        return popupElement;
    }

    // ==================== Event Listeners ====================
    function setupEventListeners() {
        const elements = {
            sheetIdInput: document.getElementById('sheetIdInput'),
            saveSheetIdBtn: document.getElementById('saveSheetIdBtn'),
            searchInput: document.getElementById('searchInput'),
            treeContainer: document.getElementById('treeContainer'),
            launchBtn: document.getElementById('launchBtn'),
            newChatBtn: document.getElementById('newChatBtn'),
            closeOriginalCheckbox: document.getElementById('closeOriginalCheckbox'),
            chatNamingCheckbox: document.getElementById('chatNamingCheckbox'),
            statusMessage: document.getElementById('statusMessage')
        };

        // Close popup when clicking outside
        document.addEventListener('click', (e) => {
            if (isPopupVisible && popupElement && !popupElement.contains(e.target)) {
                hidePopup();
            }
        });

        // Close on Escape
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && isPopupVisible) {
                hidePopup();
            }
        });

        // Close when tab becomes hidden (user switches tabs)
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && isPopupVisible) {
                hidePopup();
            }
        });

        // Close when window loses focus
        window.addEventListener('blur', () => {
            if (isPopupVisible) {
                hidePopup();
            }
        });

        // Search
        elements.searchInput.addEventListener('input', (e) => {
            const query = e.target.value.toLowerCase().trim();
            const filtered = query === '' ? promptsData : 
                promptsData.filter(p => 
                    p.name.toLowerCase().includes(query) ||
                    (p.category && p.category.toLowerCase().includes(query))
                );
            renderTree(filtered, elements.treeContainer);
        });

        // Save sheet ID
        elements.saveSheetIdBtn.addEventListener('click', async () => {
            const newId = elements.sheetIdInput.value.trim();
            if (!newId) {
                showStatusMessage('Please enter a Sheet ID', 'error', elements);
                return;
            }
            
            SHEET_CSV_URL = `https://docs.google.com/spreadsheets/d/${newId}/export?format=csv`;
            
            elements.saveSheetIdBtn.textContent = 'Saving...';
            elements.saveSheetIdBtn.disabled = true;
            
            try {
                await sendMessage({ action: 'setSheetId', sheetId: newId });
                const loaded = await loadPrompts(SHEET_CSV_URL, elements.treeContainer);
                
                if (loaded) {
                    showStatusMessage('✅ Google Sheet loaded successfully!', 'success', elements);
                } else {
                    showStatusMessage('❌ Failed to load Google Sheet', 'error', elements);
                }
            } catch (error) {
                showStatusMessage('❌ Error loading Google Sheet', 'error', elements);
            } finally {
                elements.saveSheetIdBtn.textContent = 'Save Sheet ID';
                elements.saveSheetIdBtn.disabled = false;
            }
        });

        // Launch button
        elements.launchBtn.addEventListener('click', async () => {
            if (!selectedPrompt) {
                showStatusMessage('Please select a prompt', 'error', elements);
                return;
            }
            
            elements.launchBtn.textContent = 'Launching...';
            elements.launchBtn.disabled = true;
            
            try {
                await sendMessage({ action: 'launchPrompt', docId: selectedPrompt.id });
                hidePopup();
            } catch (error) {
                showStatusMessage('❌ Failed to launch prompt', 'error', elements);
            } finally {
                elements.launchBtn.textContent = 'Launch';
                elements.launchBtn.disabled = false;
            }
        });

        // New chat button
        elements.newChatBtn.addEventListener('click', async () => {
            const closeOriginal = elements.closeOriginalCheckbox.checked;
            
            elements.newChatBtn.textContent = 'Transferring...';
            elements.newChatBtn.disabled = true;
            
            try {
                await sendMessage({ action: 'newChatWithContext', closeOriginal });
                hidePopup();
            } catch (error) {
                showStatusMessage('❌ Failed to transfer context', 'error', elements);
            } finally {
                elements.newChatBtn.textContent = 'New Chat with Context';
                elements.newChatBtn.disabled = false;
            }
        });

        // Chat naming checkbox
        elements.chatNamingCheckbox.addEventListener('change', async () => {
            const enabled = elements.chatNamingCheckbox.checked;
            try {
                await sendMessage({ action: 'setChatNamingSetting', enabled });
            } catch (error) {
                console.error('Error saving chat naming setting:', error);
                elements.chatNamingCheckbox.checked = !enabled;
            }
        });
    }

    // ==================== Helper Functions ====================
    function showPopup() {
        if (!popupElement) createPopup();
        popupElement.style.display = 'block';
        isPopupVisible = true;
    }

    function hidePopup() {
        if (popupElement) {
            popupElement.style.display = 'none';
        }
        isPopupVisible = false;
    }

    function showStatusMessage(message, type, elements) {
        elements.statusMessage.textContent = message;
        elements.statusMessage.className = type;
        elements.statusMessage.style.display = 'block';
        
        setTimeout(() => {
            elements.statusMessage.style.display = 'none';
        }, 3000);
    }

    async function sendMessage(message) {
        return new Promise((resolve, reject) => {
            try {
                chrome.runtime.sendMessage(message, (response) => {
                    if (chrome.runtime.lastError) {
                        // Check if it's a connection error
                        const error = chrome.runtime.lastError;
                        if (error.message?.includes('Could not establish connection') ||
                            error.message?.includes('Receiving end does not exist')) {
                            console.warn('[AI Prompt Launcher] Background script not responding, this is normal during initial load');
                        }
                        reject(error);
                    } else {
                        resolve(response);
                    }
                });
            } catch (error) {
                console.error('[AI Prompt Launcher] Error sending message:', error);
                reject(error);
            }
        });
    }

    async function loadSavedData(retryCount = 0) {
        const maxRetries = 3;
        
        try {
            // Load sheet ID
            const result = await sendMessage({ action: 'getSheetId' });
            if (result && result.success && result.sheetId) {
                SHEET_CSV_URL = `https://docs.google.com/spreadsheets/d/${result.sheetId}/export?format=csv`;
                document.getElementById('sheetIdInput').value = result.sheetId;
                await loadPrompts(SHEET_CSV_URL, document.getElementById('treeContainer'));
            }

            // Load chat naming setting
            const namingResult = await sendMessage({ action: 'getChatNamingSetting' });
            if (namingResult && namingResult.success) {
                document.getElementById('chatNamingCheckbox').checked = namingResult.enabled;
            } else {
                document.getElementById('chatNamingCheckbox').checked = false;
            }
        } catch (error) {
            // Retry if connection error and haven't exceeded max retries
            if ((error.message?.includes('Could not establish connection') ||
                 error.message?.includes('Receiving end does not exist')) && 
                retryCount < maxRetries) {
                console.log(`[AI Prompt Launcher] Retrying to load saved data... (${retryCount + 1}/${maxRetries})`);
                await new Promise(resolve => setTimeout(resolve, 500 * (retryCount + 1)));
                return loadSavedData(retryCount + 1);
            }
            
            // Only log unexpected errors
            if (!error.message?.includes('Could not establish connection') &&
                !error.message?.includes('Receiving end does not exist')) {
                console.error('[AI Prompt Launcher] Error loading saved data:', error);
            }
        }
    }

    async function loadPrompts(url, container) {
        try {
            const res = await fetch(url);
            
            if (!res.ok) {
                throw new Error(`Failed to fetch: ${res.status}`);
            }
            
            const text = await res.text();
            const lines = text.trim().split('\n');
            
            if (lines.length < 2) {
                throw new Error('Sheet is empty');
            }
            
            promptsData = lines.slice(1)
                .map(line => {
                    const [name, id, category] = line.split(',').map(s => s.trim());
                    return name && id ? { name, id, category: category || '' } : null;
                })
                .filter(Boolean);

            renderTree(promptsData, container);
            return true;
        } catch (error) {
            container.innerHTML = '<div style="padding: 15px; text-align: center; color: #aaa; font-size: 0.85rem;">Failed to load prompts</div>';
            return false;
        }
    }

    function renderTree(prompts, container) {
        selectedPrompt = null;
        container.innerHTML = '';

        if (prompts.length === 0) {
            container.innerHTML = '<div style="padding: 15px; text-align: center; color: #aaa; font-size: 0.85rem;">No prompts found</div>';
            return;
        }

        const tree = buildHierarchy(prompts);
        renderNode(tree, container, 0);
    }

    function buildHierarchy(prompts) {
        const tree = { children: {}, prompts: [] };

        prompts.forEach(prompt => {
            if (!prompt.category) {
                tree.prompts.push(prompt);
            } else {
                const parts = prompt.category.split('>').map(p => p.trim());
                let current = tree;

                parts.forEach(part => {
                    if (!current.children[part]) {
                        current.children[part] = { children: {}, prompts: [] };
                    }
                    current = current.children[part];
                });
                current.prompts.push(prompt);
            }
        });

        return tree;
    }

    function renderNode(node, container, level) {
        // Render prompts first
        node.prompts.forEach(prompt => {
            const item = document.createElement('div');
            item.className = 'tree-item';
            item.style.paddingLeft = `${10 + (level * 12)}px`;
            item.textContent = prompt.name;
            
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                document.querySelectorAll('.tree-item').forEach(el => el.classList.remove('selected'));
                item.classList.add('selected');
                selectedPrompt = prompt;
            });

            container.appendChild(item);
        });

        // Render categories
        Object.keys(node.children).sort().forEach(category => {
            const categoryDiv = document.createElement('div');
            categoryDiv.className = 'tree-category';
            categoryDiv.style.paddingLeft = `${10 + (level * 12)}px`;
            categoryDiv.innerHTML = `
                <span>${category}</span>
                <span class="arrow">▶</span>
            `;

            const childrenDiv = document.createElement('div');
            childrenDiv.style.display = 'none';

            categoryDiv.addEventListener('click', (e) => {
                e.stopPropagation();
                const arrow = categoryDiv.querySelector('.arrow');
                const isExpanded = childrenDiv.style.display === 'block';
                childrenDiv.style.display = isExpanded ? 'none' : 'block';
                arrow.classList.toggle('expanded');
            });

            container.appendChild(categoryDiv);
            container.appendChild(childrenDiv);
            renderNode(node.children[category], childrenDiv, level + 1);
        });
    }

    // ==================== Message Listener ====================
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        console.log('[AI Prompt Launcher] Received message:', request.action);
        
        if (request.action === 'showPopup') {
            showPopup();
            sendResponse({ success: true });
        } else if (request.action === 'hidePopup') {
            hidePopup();
            sendResponse({ success: true });
        } else if (request.action === 'togglePopup') {
            isPopupVisible ? hidePopup() : showPopup();
            sendResponse({ success: true });
        }
        
        return true;
    });

    console.log('[AI Prompt Launcher] Content script loaded successfully');
}
