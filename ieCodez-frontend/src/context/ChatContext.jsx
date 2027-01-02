import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { ModelService, getModelCapabilities } from '../lib/llm/ModelService';
import { PROVIDERS, providerInfo, keyProviders } from '../lib/llm/providers';
import { validChatImport } from '../lib/chat-ui';
import { BRIDGE_HTTP } from '../lib/plugins';

const makeChat = (initial = {}) => {
    const id = initial.id || crypto.randomUUID();
    return {
        id,
        workspaceId: initial.workspaceId || id,
        title: 'New chat',
        artifacts: [],
        createdAt: Date.now(),
        ...initial,
        messages: (initial.messages || []).map(message => ({ ...message, id: crypto.randomUUID(), timestamp: Date.now() }))
    };
};

const modelService = new ModelService();
const ChatContext = createContext();

export function ChatProvider({ children }) {
    const historyNeedsRecovery = useRef(false);
    const [chats, setChats] = useState(() => {
        try {
            const raw = localStorage.getItem('chat_history');
            if (!raw) return [makeChat()];
            const saved = JSON.parse(raw);
            if (validChatImport(saved)) return saved.map(chat => ({ ...chat, artifacts: chat.artifacts || [] }));
            historyNeedsRecovery.current = true;
        } catch { historyNeedsRecovery.current = true; }
        return [makeChat()];
    });
    const [currentChatId, setCurrentChatId] = useState(() => {
        const saved = localStorage.getItem('current_chat_id');
        return chats.some(chat => chat.id === saved) ? saved : chats[0].id;
    });
    const [isLoading, setIsLoading] = useState(false);
    const [isIncognitoMode, setIsIncognitoMode] = useState(false);
    const [privateChat, setPrivateChat] = useState(() => makeChat());
    const [persistenceError, setPersistenceError] = useState('');
    const [preservedWorkspaces, setPreservedWorkspaces] = useState(() => {
        try {
            const raw = JSON.parse(localStorage.getItem('iecodez_artifact_workspaces_v1') || '[]');
            return Array.isArray(raw) ? raw : [];
        } catch { return []; }
    });
    const currentChat = isIncognitoMode ? privateChat : chats.find(chat => chat.id === currentChatId) || chats[0];
    const messages = currentChat.messages;
    const artifacts = currentChat.artifacts;
    const updateCurrentChat = useCallback(update => {
        if (isIncognitoMode) setPrivateChat(update);
        else setChats(previous => previous.map(chat => chat.id === currentChatId ? update(chat) : chat));
    }, [currentChatId, isIncognitoMode]);
    const setArtifacts = useCallback(update => updateCurrentChat(chat => ({
        ...chat, artifacts: typeof update === 'function' ? update(chat.artifacts) : update
    })), [updateCurrentChat]);
    const toggleIncognitoMode = useCallback(() => {
        if (!isIncognitoMode) setPrivateChat(makeChat());
        setIsIncognitoMode(previous => !previous);
    }, [isIncognitoMode]);

    // User Name - persisted to localStorage
    const [userName, setUserNameState] = useState(() => {
        return localStorage.getItem('user_name') || '';
    });

    const setUserName = useCallback((name) => {
        setUserNameState(name);
        localStorage.setItem('user_name', name);
    }, []);

    // Custom System Prompt - persisted to localStorage
    const [customSystemPrompt, setCustomSystemPromptState] = useState(() => {
        return localStorage.getItem('custom_system_prompt') || '';
    });

    const setCustomSystemPrompt = useCallback((prompt) => {
        setCustomSystemPromptState(prompt);
        localStorage.setItem('custom_system_prompt', prompt);
    }, []);

    const dbHydratedRef = useRef(false);

    useEffect(() => {
        let cancelled = false;
        fetch(`${BRIDGE_HTTP}/api/db/state`)
            .then(r => r.json())
            .then(res => {
                if (cancelled || !res?.ok || !res.state) return;
                const remoteChats = res.state.chats;
                if (validChatImport(remoteChats) && remoteChats.length) {
                    setChats(prev => {
                        const map = new Map();
                        for (const c of prev) {
                            if (c?.id && (c.messages?.length > 0 || prev.length > 1)) map.set(c.id, c);
                        }
                        for (const c of remoteChats) {
                            const existing = map.get(c.id);
                            if (!existing || (c.updatedAt || 0) >= (existing.updatedAt || 0)) {
                                map.set(c.id, { ...c, artifacts: c.artifacts || [] });
                            }
                        }
                        const merged = [...map.values()].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
                        return merged.length ? merged : prev;
                    });
                    if (res.state.currentChatId && remoteChats.some(c => c.id === res.state.currentChatId)) {
                        setCurrentChatId(prev => prev && chats.some(c => c.id === prev && c.messages?.length > 0) ? prev : res.state.currentChatId);
                    }
                }
                if (Array.isArray(res.state.preservedWorkspaces)) {
                    setPreservedWorkspaces(prev => {
                        const map = new Map();
                        for (const w of prev) if (w?.workspaceId) map.set(w.workspaceId, w);
                        for (const w of res.state.preservedWorkspaces) if (w?.workspaceId) map.set(w.workspaceId, w);
                        return [...map.values()];
                    });
                }
            })
            .catch(() => {})
            .finally(() => { dbHydratedRef.current = true; });
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        if (historyNeedsRecovery.current) { setPersistenceError('Saved history could not be read and has not been overwritten. Import a valid backup or explicitly delete saved chats in Data controls to resume saving.'); return; }
        try {
            localStorage.setItem('chat_history', JSON.stringify(chats));
            localStorage.setItem('current_chat_id', currentChatId);
            localStorage.setItem('iecodez_artifact_workspaces_v1', JSON.stringify(preservedWorkspaces));
            setPersistenceError('');
        } catch {
            setPersistenceError('Browser storage is full or unavailable. Export your chats before closing this page.');
        }
        if (!dbHydratedRef.current || isIncognitoMode) return;
        const timer = setTimeout(() => {
            fetch(`${BRIDGE_HTTP}/api/db/state`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ state: { chats, currentChatId, preservedWorkspaces } }),
            }).catch(() => {});
        }, 800);
        return () => clearTimeout(timer);
    }, [chats, currentChatId, preservedWorkspaces, isIncognitoMode]);

    const createNewChat = useCallback((initial = {}) => {
        const newChat = makeChat(initial);
        if (isIncognitoMode) setPrivateChat(newChat);
        else {
            setChats(previous => [newChat, ...previous]);
            setCurrentChatId(newChat.id);
        }
        setCurrentArtifactId(null);
        setIsArtifactOpen(false);
    }, [isIncognitoMode]);
    const switchToChat = useCallback(chatId => {
        setIsIncognitoMode(false);
        setCurrentChatId(chatId);
        setCurrentArtifactId(null);
        setIsArtifactOpen(false);
    }, []);
    const deleteChat = useCallback((chatId, { keepArtifacts = false } = {}) => {
        if (isIncognitoMode && privateChat.id === chatId) { setPrivateChat(makeChat()); return; }
        const target = chats.find(chat => chat.id === chatId);
        const wsId = target?.workspaceId || target?.id || chatId;
        if (keepArtifacts && target) {
            setPreservedWorkspaces(prev => {
                const rest = prev.filter(w => w.workspaceId !== wsId);
                return [{ id: wsId, workspaceId: wsId, title: target.title || 'Saved Project', createdAt: target.createdAt || Date.now(), updatedAt: Date.now() }, ...rest];
            });
        } else if (wsId) {
            fetch(`${BRIDGE_HTTP}/api/workspace?workspaceId=${encodeURIComponent(wsId)}`, { method: 'DELETE' }).catch(() => {});
        }
        const remaining = chats.filter(chat => chat.id !== chatId);
        const next = remaining.length ? remaining : [makeChat()];
        setChats(next);
        if (chatId === currentChatId) {
            setCurrentChatId(next[0].id);
            setCurrentArtifactId(null);
            setIsArtifactOpen(false);
        }
    }, [chats, currentChatId, isIncognitoMode, privateChat.id]);

    const deletePreservedWorkspace = useCallback((wsId) => {
        setPreservedWorkspaces(prev => prev.filter(w => w.workspaceId !== wsId));
        if (wsId) {
            fetch(`${BRIDGE_HTTP}/api/workspace?workspaceId=${encodeURIComponent(wsId)}`, { method: 'DELETE' }).catch(() => {});
        }
    }, []);

    const createChatFromWorkspace = useCallback((workspace) => {
        if (!workspace?.workspaceId) return;
        const nextChat = makeChat({
            workspaceId: workspace.workspaceId,
            title: `${workspace.title || 'Project'} (continued)`,
        });
        setIsIncognitoMode(false);
        setChats(prev => [nextChat, ...prev]);
        setCurrentChatId(nextChat.id);
        setCurrentArtifactId(null);
        setIsArtifactOpen(false);
    }, []);
    const renameChat = useCallback((chatId, title) => {
        const trimmed = title.trim().slice(0, 120);
        if (!trimmed) return;
        if (isIncognitoMode && privateChat.id === chatId) setPrivateChat(chat => ({ ...chat, title: trimmed }));
        else setChats(previous => previous.map(chat => chat.id === chatId ? { ...chat, title: trimmed } : chat));
    }, [isIncognitoMode, privateChat.id]);
    const importChats = useCallback(imported => {
        if (!validChatImport(imported)) throw new Error('Choose a valid Open Claude chat export.');
        historyNeedsRecovery.current = false;
        const restored = imported.map(chat => makeChat({ ...chat, id: crypto.randomUUID(), artifacts: chat.artifacts || [] }));
        setChats(previous => [...restored, ...previous]);
        setCurrentChatId(restored[0].id);
        setIsIncognitoMode(false);
    }, []);
    const deleteAllChats = useCallback(() => {
        historyNeedsRecovery.current = false;
        const fresh = makeChat();
        setChats([fresh]);
        setCurrentChatId(fresh.id);
        setIsArtifactOpen(false);
    }, []);

    // Provider and Model Selection
    const [selectedProvider, setSelectedProvider] = useState(() => {
        const saved = localStorage.getItem('selected_provider');
        return saved && saved !== 'openclaude' ? saved : 'iecloudbase';
    });
    const [selectedModel, setSelectedModel] = useState(() => {
        const saved = localStorage.getItem('selected_model');
        return saved && saved !== 'openclaude-default' ? saved : '';
    });
    const [agentMode, setAgentModeState] = useState(
        () => localStorage.getItem('openclaude_agent_mode') === 'true'
    );
    const setAgentMode = useCallback((enabled) => {
        const next = Boolean(enabled);
        setAgentModeState(next);
        localStorage.setItem('openclaude_agent_mode', String(next));
    }, []);
    const [coworkMode, setCoworkModeState] = useState(
        () => localStorage.getItem('iecodez_cowork_mode') === 'true'
    );
    const setCoworkMode = useCallback((enabled) => {
        const next = Boolean(enabled);
        setCoworkModeState(next);
        localStorage.setItem('iecodez_cowork_mode', String(next));
    }, []);
    const [coworkFolder, setCoworkFolderState] = useState(
        () => localStorage.getItem('iecodez_cowork_folder') || ''
    );
    const setCoworkFolder = useCallback((folder) => {
        const next = String(folder || '').trim();
        setCoworkFolderState(next);
        localStorage.setItem('iecodez_cowork_folder', next);
    }, []);

    // Available models from all providers
    const [availableModels, setAvailableModels] = useState(() => Object.fromEntries(PROVIDERS.map(provider => [provider.id, []])));

    // Current model capabilities
    const [currentModelCapabilities, setCurrentModelCapabilities] = useState({
        text: true,
        image: false,
        audio: false,
        video: false
    });

    const [isLoadingModels, setIsLoadingModels] = useState(false);

    // Artifacts
    const [currentArtifactId, setCurrentArtifactId] = useState(null);
    const [isArtifactOpen, setIsArtifactOpen] = useState(false);
    const [sidePanelOpen, setSidePanelOpenState] = useState(() => localStorage.getItem('side_panel_open') === 'true');
    const [previewRequest, setPreviewRequest] = useState(null);
    const [skillFileRequest, setSkillFileRequest] = useState(null);

    const setSidePanelOpen = useCallback((nextOrFn) => {
        setSidePanelOpenState(prev => {
            const next = typeof nextOrFn === 'function' ? nextOrFn(prev) : Boolean(nextOrFn);
            localStorage.setItem('side_panel_open', String(next));
            return next;
        });
    }, []);

    const openInSidePanel = useCallback((url) => {
        if (!url) return;
        setSidePanelOpen(true);
        setPreviewRequest({ url, nonce: Date.now() });
    }, [setSidePanelOpen]);

    const openSkillInSidePanel = useCallback((skill) => {
        if (!skill) return;
        setSidePanelOpen(true);
        setSkillFileRequest({ skill, nonce: Date.now() });
    }, [setSidePanelOpen]);

    const addArtifact = useCallback((artifact) => {
        const newArtifact = { ...artifact, id: crypto.randomUUID(), createdAt: Date.now() };
        setArtifacts(prev => [newArtifact, ...prev]);
        setCurrentArtifactId(newArtifact.id);
        setIsArtifactOpen(true);
        return newArtifact.id;
    }, [setArtifacts]);

    const updateArtifactContent = useCallback((id, content) => {
        setArtifacts(prev => prev.map(art =>
            art.id === id ? { ...art, content } : art
        ));
    }, [setArtifacts]);

    const getArtifact = useCallback((id) => {
        return artifacts.find(a => a.id === id);
    }, [artifacts]);

    // API Keys
    const [apiKeys, setApiKeys] = useState(() => Object.fromEntries([...keyProviders, 'tavily'].map(provider => [provider, localStorage.getItem(`${provider}_key`) || ''])));
    const [serverIecloudbaseConfigured, setServerIecloudbaseConfigured] = useState(false);
    const [customBaseUrl, setCustomBaseUrlState] = useState(() => localStorage.getItem('custom_base_url') || '');

    useEffect(() => {
        let cancelled = false;
        const loadServerConfig = async () => {
            for (const url of [`${BRIDGE_HTTP}/api/config`, `${BRIDGE_HTTP}/api/engines`]) {
                try {
                    const r = await fetch(url);
                    if (!r.ok) continue;
                    const cfg = await r.json();
                    if (!cancelled && cfg?.iecloudbaseConfigured) {
                        setServerIecloudbaseConfigured(true);
                        return;
                    }
                } catch { /* try next */ }
            }
        };
        loadServerConfig();
        const retryTimer = setTimeout(() => { if (!cancelled) loadServerConfig(); }, 2500);
        return () => { cancelled = true; clearTimeout(retryTimer); };
    }, []);
    const setCustomBaseUrl = url => { setCustomBaseUrlState(url); localStorage.setItem('custom_base_url', url); };

    const updateApiKey = (provider, key) => {
        setApiKeys(prev => ({ ...prev, [provider]: key }));
        localStorage.setItem(`${provider}_key`, key);
    };

    const updateProvider = (provider) => {
        setSelectedProvider(provider);
        localStorage.setItem('selected_provider', provider);
        // Auto-select first model if current selection is from different provider
        const modelsForProvider = availableModels[provider];
        if (modelsForProvider && modelsForProvider.length > 0) {
            if (!selectedModel || !modelsForProvider.find(m => m.id === selectedModel)) {
                updateModel(modelsForProvider[0].id);
            }
        } else {
            const fallback = providerInfo(provider)?.defaultModel;
            if (fallback !== undefined) updateModel(fallback);
        }
    };

    const updateModel = (modelId) => {
        setSelectedModel(modelId);
        localStorage.setItem('selected_model', modelId);
    };

    const fetchModels = useCallback(async () => {
        setIsLoadingModels(true);
        try {
            const models = await modelService.getAllModels(apiKeys, { customBaseUrl, serverIecloudbaseConfigured });
            setAvailableModels(models);

            // Auto-select first available model if none selected (or if migrated from removed openclaude provider)
            if (!selectedModel || selectedModel === 'openclaude-default' || selectedProvider === 'openclaude') {
                for (const { id: provider } of PROVIDERS) {
                    if (models[provider] && models[provider].length > 0) {
                        const preferred = models[provider].find(model => model.id === providerInfo(provider)?.defaultModel) || models[provider][0];
                        setSelectedProvider(provider);
                        setSelectedModel(preferred.id);
                        localStorage.setItem('selected_provider', provider);
                        localStorage.setItem('selected_model', preferred.id);
                        break;
                    }
                }
            }
        } catch (error) {
            console.error('Error fetching models:', error);
        } finally {
            setIsLoadingModels(false);
        }
    }, [apiKeys, selectedModel, customBaseUrl, serverIecloudbaseConfigured]);

    // Fetch models when API keys or server-side ieCloudbase config change
    const keySignature = keyProviders.map(provider => apiKeys[provider]).join('\n') + customBaseUrl + String(serverIecloudbaseConfigured);
    useEffect(() => {
        if (keySignature.trim() || serverIecloudbaseConfigured) {
            fetchModels();
        }
    }, [keySignature, serverIecloudbaseConfigured]);

    // Update capabilities dynamically when model or provider changes
    useEffect(() => {
        if (selectedModel) {
            const providerModels = availableModels[selectedProvider] || [];
            const foundModel = providerModels.find(m => m.id === selectedModel);
            const capabilities = foundModel?.capabilities || getModelCapabilities(selectedModel, selectedProvider);
            setCurrentModelCapabilities(capabilities);
        }
    }, [selectedModel, selectedProvider, availableModels]);

    const addMessage = useCallback((role, content, metadata = {}, thinking = null, images = []) => {
        const safeMetadata = metadata || {};
        const newMessage = {
            role,
            content,
            id: crypto.randomUUID(),
            timestamp: Date.now(),
            metadata: safeMetadata, // Store full metadata object
            // Legacy fields for backward compatibility
            thinking: thinking || safeMetadata.thinking || null,
            thinkingTokens: safeMetadata.thinkingTokens || null,
            duration: safeMetadata.duration || null,
            // Image support
            images: images || []
        };
        updateCurrentChat(chat => ({
            ...chat,
            title: role === 'user' && chat.messages.length === 0 ? (content || 'Attachment').slice(0, 50) : chat.title,
            messages: [...chat.messages, newMessage], updatedAt: Date.now()
        }));
    }, [updateCurrentChat]);

    const clearChat = useCallback(() => {
        updateCurrentChat(chat => ({ ...chat, messages: [], artifacts: [] }));
        setCurrentArtifactId(null);
        setIsArtifactOpen(false);
    }, [updateCurrentChat]);

    const refreshModels = useCallback(() => {
        modelService.clearCache();
        fetchModels();
    }, [fetchModels]);

    return (
        <ChatContext.Provider value={{
            messages,
            addMessage,
            updateCurrentChat,
            isLoading,
            setIsLoading,
            selectedProvider,
            selectedModel,
            agentMode,
            setAgentMode,
            coworkMode,
            setCoworkMode,
            coworkFolder,
            setCoworkFolder,
            updateProvider,
            updateModel,
            availableModels,
            isLoadingModels,
            fetchModels,
            refreshModels,
            apiKeys,
            updateApiKey,
            serverIecloudbaseConfigured,
            customBaseUrl,
            setCustomBaseUrl,
            clearChat,
            artifacts,
            addArtifact,
            updateArtifactContent,
            getArtifact,
            currentArtifactId,
            setCurrentArtifactId,
            isArtifactOpen,
            setIsArtifactOpen,
            sidePanelOpen,
            setSidePanelOpen,
            previewRequest,
            openInSidePanel,
            skillFileRequest,
            openSkillInSidePanel,
            // Chat history
            chats,
            currentChatId: currentChat.id,
            currentChat,
            createNewChat,
            switchToChat,
            deleteChat,
            preservedWorkspaces,
            deletePreservedWorkspace,
            createChatFromWorkspace,
            renameChat,
            importChats,
            deleteAllChats,
            persistenceError,
            // Incognito mode
            isIncognitoMode,
            toggleIncognitoMode,
            // User settings
            userName,
            setUserName,
            customSystemPrompt,
            setCustomSystemPrompt,
            // Model capabilities
            currentModelCapabilities,
            supportsImages: currentModelCapabilities.image,
            supportsAudio: currentModelCapabilities.audio,
            supportsVideo: currentModelCapabilities.video
        }}>
            {children}
        </ChatContext.Provider>
    );
}

export function useChat() {
    const context = useContext(ChatContext);
    if (!context) {
        throw new Error('useChat must be used within a ChatProvider');
    }
    return context;
}
