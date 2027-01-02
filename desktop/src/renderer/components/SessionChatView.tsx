import { conversationTitle } from '../../shared/conversation-title';
import useGuideHighlight from './getting-started/useGuideHighlight';
import { preserveOnboardingAnimation } from './getting-started/OnboardingMessage';
import useOnboardingConversation, { onboardingId } from './getting-started/useOnboardingConversation';
import RunnerGameView from './getting-started/RunnerGameView';
import type { RunnerTutorialState } from '../../shared/runner-tutorial';
import type { UnderstandingCheckResult } from '../../shared/understanding-check';
import useWorkflowChapter from './training/useWorkflowChapter';
import WorkflowUnlock from './training/WorkflowUnlock';
import WorkflowTrainingBanner from './training/WorkflowTrainingBanner';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import TokenUsageAccess from './chat/TokenUsageAccess';
import TokenTrainingBanner from './training/TokenTrainingBanner';
import TokenTrainingQuestion from './training/TokenTrainingQuestion';
import useTokenChapter from './training/useTokenChapter';
import useModelChapter from './training/useModelChapter';
import ModelQuest from './training/ModelQuest';
import subscribeCocoSleepMode from '../services/coco-sleep-mode';
import ChatComparisonLayout from './chat/ChatComparisonLayout';
import useParallelConversation from './chat/useParallelConversation';
import useToolTrainingSession from './training/useToolTrainingSession';
import TrainingView from './TrainingView';
import ContextTrainingBanner from './training/ContextTrainingBanner';
import ContextViewerAccess from './chat/ContextViewerAccess';
import useContextChapterProgress from './training/useContextChapterProgress';
import ToolTrainingBanner from './training/ToolTrainingBanner';
import ToolViewerAccess from './chat/ToolViewerAccess';
import useToolChapterProgress from './training/useToolChapterProgress';
import useStudyAccess from '../useStudyAccess';
import 'katex/dist/katex.min.css';
import './getting-started/FirstSession.css';
import {
  startVoiceRecorder,
  type ActiveVoiceRecorder,
  type VoiceRecorderStatus,
} from '../voice-recorder';
import type { LLMCallMetrics, TutorToolCall } from './observation-types';
import { defaultMode, normalizeSupportedModes } from '../../shared/agent-modes';
import type { AgentModeId } from '../../shared/agent-modes';
import type { AgentActivity } from '../../shared/agent-execution';
import { runnerFourDPages } from '../../shared/runner-tutorial';
import type { ChatSuggestion } from '../../shared/chat-suggestion';
import { suggestionMessage } from './chat/MessageContent';
import { copyableMessageText, makeMessageId } from './chat/message-format';
import type {
  ChatMessage,
  SavedConversation,
  ServiceHealthView,
  SleepingServiceHealthView,
  SystemPermissionTarget,
  SystemPermissionHealth,
  WakeWordSettingsInfo,
} from './chat/types';
import { S } from './chat/styles';
import ChatHeader from './chat/ChatHeader';
import ChatTranscript from './chat/ChatTranscript';
import ChatComposer from './chat/ChatComposer';
import TutorModelPicker from './chat/TutorModelPicker';
import DesktopWorkspace from './chat/DesktopWorkspace';
import ConversationSidebar from './chat/ConversationSidebar';
import HealthSettings from './chat/HealthSettings';
import PreferencesSettings from './chat/PreferencesSettings';
import AccountSettings from './chat/AccountSettings';
import SettingsPanel from './chat/SettingsPanel';
import McpSettings from './chat/McpSettings';
import TokenUsageSettings from './chat/TokenUsageSettings';
import MemorySettings from './chat/MemorySettings';
import SidePanel, { SidePanelContext, type SidePanelContent } from './chat/SidePanel';

export { ToolCallCard } from './chat/ToolCallCard';

const FOLLOW_THRESHOLD_PX = 48;

function SessionChatContent() {
  const contextUnlocked = React.useContext(ContextViewerAccess);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [pendingContextLabel, setPendingContextLabel] = useState<string | null>(
    null,
  );
  // The pending context is a suggestion shown in the transcript, so the
  // composer invites questions about it instead of showing a context chip.
  const [discussingSuggestion, setDiscussingSuggestion] = useState(false);
  const [composerFocusRequest, setComposerFocusRequest] = useState(0);
  const [sending, setSending] = useState(false);
  const [voiceState, setVoiceState] = useState<
    'idle' | 'requesting' | VoiceRecorderStatus
  >('idle');
  const [voiceError, setVoiceError] = useState('');
  const [startingNewSession, setStartingNewSession] = useState(false);
  const [checkingUnderstanding, setCheckingUnderstanding] = useState(false);
  const checkingUnderstandingRef = useRef(false);
  const [understandingError, setUnderstandingError] = useState('');
  const [problem, setProblem] = useState('');
  const [expanded, setExpanded] = useState(true);
  const [activePage, setActivePage] = useState<'chat' | 'tasks' | 'settings'>(
    'chat',
  );
  const [chatInviteArticleId, setChatInviteArticleId] = useState<string | null>(null);
  const [trainingRefreshKey, setTrainingRefreshKey] = useState(0);
  const changeExpanded = (value: boolean) => {
    setExpanded(value);
    window.electron?.ipcRenderer.sendMessage('toggle-float-window', {
      expanded: value,
    });
  };
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'float-window-state',
      (payload) => {
        setExpanded(!(payload as { isFloat: boolean }).isFloat);
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);
  const [contentZoomFactor, setContentZoomFactor] = useState(1);
  const [settingsPage, setShowSettings] = useState<boolean | 'connections'>(false);
  const showSettings = Boolean(settingsPage);
  const [showHistory, setShowHistory] = useState(false);
  const studyAccess = useStudyAccess();
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [reviewing, setReviewing] = useState<SavedConversation | null>(null);
  const [openTabs, setOpenTabs] = useState<SavedConversation[]>([]);
  const closedTabIds = useRef(new Set<string>());
  const [switchingConversation, setSwitchingConversation] = useState(false);
  const switchingConversationRef = useRef(false);
  const [profile, setProfile] = useState<{
    scenario: string;
    aiTools: string[];
    hideAvatar: boolean;
  }>({
    scenario: 'everyday_support',
    aiTools: [],
    hideAvatar: false,
  });
  const [currentTutorModelId, setCurrentTutorModelId] = useState('');
  const [supportPause, setSupportPause] = useState('');
  const [serviceHealth, setServiceHealth] = useState<ServiceHealthView | null>(
    null,
  );
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState('');
  const healthRequestRevision = useRef(0);
  const [systemPermissionHealth, setSystemPermissionHealth] =
    useState<SystemPermissionHealth>({ missing: [] });
  const [permissionOpening, setPermissionOpening] =
    useState<SystemPermissionTarget | null>(null);
  const [permissionError, setPermissionError] = useState('');
  const [cocoSleeping, setCocoSleeping] = useState(false);
  const [cocoSleepModeKnown, setCocoSleepModeKnown] = useState(false);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [wakeWordStatus, setWakeWordStatus] =
    useState<WakeWordSettingsInfo['status']>('disabled');
  const [wakeWordDetail, setWakeWordDetail] = useState('');
  const [wakeWordCaptureError, setWakeWordCaptureError] = useState('');
  const [wakeWordSaving, setWakeWordSaving] = useState(false);
  const [editHideAvatar, setEditHideAvatar] = useState(false);
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'avatar-visibility-changed',
      (value) => {
        const next = value as { hideAvatar?: boolean } | undefined;
        if (typeof next?.hideAvatar === 'boolean')
          setEditHideAvatar(next.hideAvatar);
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [avatarSaveError, setAvatarSaveError] = useState('');
  // Long-term agent memory (loaded from / saved to the tutor server).
  const [memoryDraft, setMemoryDraft] = useState('');
  const [memoryLoaded, setMemoryLoaded] = useState('');
  const [memoryFlash, setMemoryFlash] = useState(false);
  // Current thumbs vote per tutor message, keyed by message id. Users may
  // replace it by choosing the opposite rating.
  const [ratings, setRatings] = useState<Record<string, 'up' | 'down'>>({});
  const [copiedMessageKey, setCopiedMessageKey] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pendingHotkeyImagesRef = useRef<Set<string>>(new Set());
  const sessionIdRef = useRef<string | null>(null);
  const [runnerState, setRunnerState] = useState<RunnerTutorialState | null>(null);
  const [runnerSessionId, setRunnerSessionId] = useState<string | null>(null);
  const [onboardingEntry, setOnboardingEntry] = useState<{sessionId: string; sequence: number} | null>(null);
  const currentTabClosed = closedTabIds.current.has(reviewing?.sessionId ?? sessionIdRef.current ?? '');
  const viewedConversationId = currentTabClosed ? null : reviewing?.sessionId ?? sessionIdRef.current;
  const { target: guideHighlight, learningStep: guideLearningStep, guide: anchoredGuide, onControlUsed } = useGuideHighlight(viewedConversationId, reviewing ? null : runnerState);
  const onboarding = useOnboardingConversation({
    state: reviewing ? null : runnerState,
    sessionId: currentTabClosed ? null : sessionIdRef.current,
    messages,
    setMessages,
    entry: onboardingEntry,
  });
  useEffect(() => {
    window.electron?.ipcRenderer.sendMessage('runner-chat-view', {
      sessionId: viewedConversationId,
      inChat: activePage === 'chat' && !showSettings,
    });
  }, [viewedConversationId, activePage, showSettings]);
  useEffect(() => {
    const loadRunnerState = () => {
      void window.electron?.ipcRenderer.invoke('runner-state').then((state) => {
        if (state?.sessionId) { setRunnerSessionId(state.sessionId);setRunnerState(state); }
      }).catch(() => {});
    };
    const focus = () => { loadRunnerState();setActivePage('chat'); setShowSettings(false); setShowHistory(false); setReviewing(null); setComposerFocusRequest((n) => n + 1); };
    const offOpen = window.electron?.ipcRenderer.on('runner-open-composer', (value: unknown) => {
      const id = (value as { sessionId?: string })?.sessionId;
      if (!id) return;
      setRunnerSessionId(id);
      if ((value as { reset?: boolean }).reset !== false) { setInput(''); setPendingImages([]); }
      focus();
    });
    const offFocus = window.electron?.ipcRenderer.on('runner-focus-composer', (value: unknown) => {
      const payload = value as { sessionId?: string; animateGreeting?: boolean };
      if (payload?.animateGreeting && payload.sessionId) {
        const sessionId = payload.sessionId;
        setOnboardingEntry(previous => ({sessionId, sequence: (previous?.sequence ?? 0) + 1}));
      }
      focus();
    });
    loadRunnerState();
    const offState=window.electron?.ipcRenderer.on('runner-state-changed',(value: unknown)=>{ const state=value as RunnerTutorialState;setRunnerState(state);setRunnerSessionId(state.sessionId); });
    return () => { if(typeof offState==='function')offState(); if (typeof offOpen === 'function') offOpen(); if (typeof offFocus === 'function') offFocus(); };
  }, []);
  useEffect(() => {
    if (!runnerSessionId || runnerSessionId !== sessionIdRef.current || !input.trim() || sending) return undefined;
    const timer = setTimeout(() => window.electron?.ipcRenderer.sendMessage('runner-draft', { sessionId: runnerSessionId, draft: input }), 1200);
    return () => clearTimeout(timer);
  }, [input, runnerSessionId, sending]);
  const toolSession = useToolTrainingSession(
    reviewing?.sessionId ?? sessionIdRef.current,
  );
  const peer = useParallelConversation(toolSession?.peerSessionId ?? null);
  const sendPeer = peer.send;
  const peerListRef = useRef<HTMLDivElement>(null);
  const peerFollowingRef = useRef(true);
  const [peerFollowing, setPeerFollowing] = useState(true);
  const handlePeerScroll = () => {
    const list = peerListRef.current;
    if (!list) return;
    const value =
      list.scrollHeight - list.scrollTop - list.clientHeight <=
      FOLLOW_THRESHOLD_PX;
    peerFollowingRef.current = value;
    setPeerFollowing(value);
  };
  const jumpToPeerLatest = () => {
    peerFollowingRef.current = true;
    setPeerFollowing(true);
    if (peerListRef.current)
      peerListRef.current.scrollTop = peerListRef.current.scrollHeight;
  };
  const peerSendRef = useRef(peer.send);
  peerSendRef.current = peer.send;
  const comparisonRef = useRef(false);
  comparisonRef.current = Boolean(toolSession);
  const mirroredVoiceRequests = useRef(new Set<string>());
  useEffect(() => {
    if (peerFollowingRef.current && peerListRef.current)
      peerListRef.current.scrollTop = peerListRef.current.scrollHeight;
  }, [peer.messages]);
  const pendingContextRef = useRef<string | null>(null);
  // What Coco saw on screen, attached to the next message as removable context.
  const pendingScreenContextRef = useRef<string | null>(null);
  const [pendingScreenContext, setPendingScreenContextState] = useState<
    string | null
  >(null);
  const setPendingScreenContext = useCallback((value: string | null) => {
    pendingScreenContextRef.current = value;
    setPendingScreenContextState(value);
  }, []);
  const messagesRef = useRef<ChatMessage[]>([]);
  const problemRef = useRef('');
  const drafts = useRef(new Map<string, {
    input: string; images: string[]; context: string | null; contextLabel: string | null;
    discussingSuggestion: boolean; screenContext: string | null; hotkeyImages: string[];
  }>());
  const draftRef = useRef({ input, images: pendingImages, context: pendingContextRef.current,
    contextLabel: pendingContextLabel, discussingSuggestion, screenContext: pendingScreenContext,
    hotkeyImages: [...pendingHotkeyImagesRef.current] });
  draftRef.current = { input, images: pendingImages, context: pendingContextRef.current,
    contextLabel: pendingContextLabel, discussingSuggestion, screenContext: pendingScreenContext,
    hotkeyImages: [...pendingHotkeyImagesRef.current] };
  const rememberCurrentConversation = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    if (!sessionId) return;
    drafts.current.set(sessionId, draftRef.current);
    // Persist even an empty tab so it can be resumed after opening another one.
    await window.electron?.ipcRenderer.invoke('save-chat-conversation', {
      sessionId, problem: problemRef.current, messages: messagesRef.current,
    });
  }, []);
  const restoreDraft = useCallback((sessionId: string) => {
    const draft = drafts.current.get(sessionId);
    setInput(draft?.input ?? '');
    setPendingImages(draft?.images ?? []);
    pendingContextRef.current = draft?.context ?? null;
    setPendingContextLabel(draft?.contextLabel ?? null);
    setDiscussingSuggestion(draft?.discussingSuggestion ?? false);
    setPendingScreenContext(draft?.screenContext ?? null);
    pendingHotkeyImagesRef.current = new Set(draft?.hotkeyImages ?? []);
  }, [setPendingScreenContext]);

  useEffect(() => {
    const sessionId = sessionIdRef.current;
    if (!sessionId || closedTabIds.current.has(sessionId) || (!messages.length && activePage !== 'chat' && (!problem.trim() || problem === 'General help session'))) return;
    setOpenTabs(tabs => {
      const existing = tabs.find(tab => tab.sessionId === sessionId);
      const tab = { ...existing, sessionId, title: conversationTitle(problem, messages, existing?.title), problem, messages, createdAt: existing?.createdAt ?? Date.now(), updatedAt: Date.now() };
      return existing ? tabs.map(item => item.sessionId === sessionId ? tab : item) : [...tabs, tab];
    });
  }, [viewedConversationId, problem, messages, activePage]);
  const cocoSleepingRef = useRef(false);
  const sleepModeRevisionRef = useRef(0);
  const voiceRecorderRef = useRef<ActiveVoiceRecorder | null>(null);
  const handleVoiceClickRef = useRef<(fromWakeWord?: boolean) => Promise<void>>(
    async () => {},
  );
  const wakeDetectionInProgressRef = useRef(false);

  useEffect(() => () => voiceRecorderRef.current?.cancel(), []);

  useEffect(() => {
    const applyZoomFactor = (value: unknown) => {
      const factor = Number(value);
      if (Number.isFinite(factor) && factor > 0) setContentZoomFactor(factor);
    };
    window.electron?.ipcRenderer
      .invoke('get-chat-content-zoom-factor')
      .then(applyZoomFactor)
      .catch(() => {});
    const cleanup = window.electron?.ipcRenderer.on(
      'chat-content-zoom-factor',
      applyZoomFactor,
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);

  const applyCocoSleepMode = useCallback((sleeping: boolean) => {
    if (cocoSleepingRef.current !== sleeping) sleepModeRevisionRef.current += 1;
    cocoSleepingRef.current = sleeping;
    setCocoSleeping(sleeping);
    setCocoSleepModeKnown(true);
    if (sleeping) {
      setServiceHealth(null);
      setHealthError('');
      setHealthLoading(false);
    }
  }, []);

  const refreshServiceHealth = useCallback(
    async (forceModelTest = false) => {
      if (cocoSleepingRef.current) return;
      const requestRevision = ++healthRequestRevision.current;
      const sleepRevision = sleepModeRevisionRef.current;
      setHealthLoading(true);
      setHealthError('');
      try {
        const result = (await window.electron?.ipcRenderer.invoke(
          'get-service-health',
          { forceModelTest },
        )) as ServiceHealthView | SleepingServiceHealthView | undefined;
        if (sleepRevision !== sleepModeRevisionRef.current || requestRevision !== healthRequestRevision.current) return;
        if (result && 'sleeping' in result) {
          if (result.sleeping) applyCocoSleepMode(true);
          else {
            setServiceHealth(null);
            setSupportPause(result.pauseReason ?? 'Proactive support is paused.');
          }
          return;
        }
        setSupportPause('');
        if (
          !result ||
          !('sensing' in result) ||
          !('tutor' in result) ||
          !result.sensing ||
          !result.tutor
        ) {
          throw new Error('No health response received.');
        }
        if (!cocoSleepingRef.current) setServiceHealth(result);
      } catch (error) {
        if (!cocoSleepingRef.current && requestRevision === healthRequestRevision.current && sleepRevision === sleepModeRevisionRef.current) {
          setHealthError(
            error instanceof Error ? error.message : String(error),
          );
        }
      } finally {
        if (!cocoSleepingRef.current && requestRevision === healthRequestRevision.current) setHealthLoading(false);
      }
    },
    [applyCocoSleepMode],
  );

  const refreshSystemPermissions = useCallback(async () => {
    try {
      const result = (await window.electron?.ipcRenderer.invoke(
        'get-system-permissions',
      )) as SystemPermissionHealth | undefined;
      if (result && Array.isArray(result.missing)) {
        setSystemPermissionHealth(result);
      }
    } catch {
      // Permission health is advisory. Leave the section hidden if macOS
      // cannot report a status instead of showing a false warning.
    }
  }, []);

  const openSystemPermission = useCallback(
    async (target: SystemPermissionTarget) => {
      setPermissionOpening(target);
      setPermissionError('');
      try {
        const result = (await window.electron?.ipcRenderer.invoke(
          'open-system-permissions',
          target,
        )) as { success?: boolean; error?: string } | undefined;
        if (!result?.success) {
          throw new Error(
            result?.error || 'Could not open macOS System Settings.',
          );
        }
        await refreshSystemPermissions();
      } catch (error) {
        setPermissionError(
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        setPermissionOpening(null);
      }
    },
    [refreshSystemPermissions],
  );

  // Keep each active conversation on disk. A short debounce avoids a write for
  // every streaming token while still preserving completed turns promptly.
  useEffect(() => {
    messagesRef.current = messages;
    problemRef.current = problem;
    if (!sessionIdRef.current || messages.length === 0) return undefined;
    const savedSessionId = sessionIdRef.current;
    const timeout = window.setTimeout(() => {
      window.electron?.ipcRenderer
        .invoke('save-chat-conversation', {
          sessionId: savedSessionId,
          problem,
          messages,
        })
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [messages, problem]);

  // Rate a tutor message. Routed main → sensing /feedback → feedback.jsonl,
  // same pipeline as the bubble reactions.
  const rateMessage = (m: ChatMessage, dir: 'up' | 'down') => {
    if (!m.id || ratings[m.id] === dir) return;
    const previousRating = ratings[m.id];
    setRatings((prev) => ({ ...prev, [m.id as string]: dir }));
    const observationId = m.suggestion?.observationId;
    if (observationId) {
      // Rate the suggestion itself too, as the pop-up does, so History shows it.
      window.electron?.ipcRenderer.sendMessage('activity-support-rated', {
        observationId,
        rating: dir,
        ratedAt: Math.floor(Date.now() / 1000),
      });
    }
    window.electron?.ipcRenderer.sendMessage('training-feedback', {
      kind: dir === 'up' ? 'thumbs_up' : 'thumbs_down',
      previous_kind: previousRating ? `thumbs_${previousRating}` : null,
      surface: 'chat',
      ...(observationId ? { observation_id: observationId } : {}),
      message_id: m.id,
      session_id: sessionIdRef.current,
      latency_s: m.ts ? (Date.now() - m.ts) / 1000 : null,
      text: m.text,
    });
  };

  const copyMessage = async (message: ChatMessage, key: string) => {
    const text = copyableMessageText(message).trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageKey(key);
      window.setTimeout(() => {
        setCopiedMessageKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      // Leave the button unchanged if the OS clipboard rejects the write.
    }
  };

  const openImagePreview = (imageDataUrl: string) => {
    window.electron?.ipcRenderer.sendMessage('open-image-preview', {
      imageDataUrl,
    });
  };

  const openImageAnnotator = (imageDataUrl: string) => {
    window.electron?.ipcRenderer.sendMessage('open-image-preview', {
      imageDataUrl,
      editable: true,
    });
  };

  // New text follows the bottom of the transcript only while the user is
  // there; scrolling up to read stops it until they return or jump back.
  const followingRef = useRef(true);
  const [following, setFollowing] = useState(true);
  const setFollowingLatest = useCallback((value: boolean) => {
    if (followingRef.current === value) return;
    followingRef.current = value;
    setFollowing(value);
  }, []);
  const handleTranscriptScroll = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    setFollowingLatest(
      list.scrollHeight - list.scrollTop - list.clientHeight <=
        FOLLOW_THRESHOLD_PX,
    );
  }, [setFollowingLatest]);
  // Jump to the latest message, e.g. after the user sends one.
  const scrollToBottom = useCallback(() => {
    setFollowingLatest(true);
    requestAnimationFrame(() => {
      // The user may have scrolled up again before this frame.
      if (followingRef.current && listRef.current)
        listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  }, [setFollowingLatest]);
  const followLatest = useCallback(() => {
    if (followingRef.current) scrollToBottom();
  }, [scrollToBottom]);

  // Main relays SSE events from the tutor service. Keep one pending tutor
  // message and update it in place so text and tool activity appear in order.
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'chat-stream-event',
      (data: any) => {
        const event = (data ?? {}) as {
          requestId?: string;
          sessionId?: string;
          type?: string;
          text?: string;
          call?: TutorToolCall;
          activity?: AgentActivity[];
          stopped?: boolean;
          guidance?: string;
          error?: string;
          observerMetrics?: LLMCallMetrics | null;
          llm_metrics?: LLMCallMetrics | null;
          tool_calls?: TutorToolCall[];
        };
        if (!event.requestId) return;
        if (event.sessionId && event.sessionId !== sessionIdRef.current) {
          if (event.type === 'done' || event.type === 'error') {
            setConversations((saved) =>
              saved.map((conversation) =>
                conversation.sessionId !== event.sessionId
                  ? conversation
                  : {
                      ...conversation,
                      messages: conversation.messages.map((message) =>
                        message.requestId !== event.requestId
                          ? message
                          : {
                              ...message,
                              isStreaming: false,
                              text:
                                event.guidance ?? event.error ?? message.text,
                            },
                      ),
                    },
              ),
            );
          }
          return;
        }
        if (
          event.type === 'transcription' &&
          event.text?.trim() &&
          comparisonRef.current &&
          !mirroredVoiceRequests.current.has(event.requestId)
        ) {
          mirroredVoiceRequests.current.add(event.requestId);
          void peerSendRef.current(event.text.trim());
        }
        setMessages((current) => {
          if (event.type === 'transcription') {
            const tutorIndex = current.findIndex(
              (message) => message.requestId === event.requestId,
            );
            const userIndex = tutorIndex - 1;
            if (userIndex >= 0 && current[userIndex]?.role === 'user') {
              return current.map((message, index) =>
                index === userIndex
                  ? { ...message, text: event.text?.trim() || message.text }
                  : message,
              );
            }
            return current;
          }
          return current.map((message) => {
            if (message.requestId !== event.requestId) return message;
            if (event.type === 'agent_activity') {
              return {
                ...message,
                activity: event.activity,
                text: event.text ?? message.text,
              };
            }
            if (event.type === 'text_delta') {
              return { ...message, text: message.text + (event.text ?? '') };
            }
            if (event.type === 'tool_call_started' && event.call) {
              return {
                ...message,
                toolCalls: [
                  ...(message.toolCalls ?? []).filter(
                    (call) => call.id !== event.call?.id,
                  ),
                  event.call,
                ],
              };
            }
            if (event.type === 'tool_call_completed' && event.call) {
              return {
                ...message,
                toolCalls: (message.toolCalls ?? []).some(
                  (call) => call.id === event.call?.id,
                )
                  ? (message.toolCalls ?? []).map((call) =>
                      call.id === event.call?.id
                        ? (event.call as TutorToolCall)
                        : call,
                    )
                  : [...(message.toolCalls ?? []), event.call],
              };
            }
            if (event.type === 'done') {
              return {
                ...message,
                text: event.guidance ?? message.text,
                activity: event.activity ?? message.activity,
                stopped: event.stopped,
                id: message.id ?? makeMessageId(),
                ts: Date.now(),
                observerMetrics: event.observerMetrics ?? null,
                tutorMetrics: event.llm_metrics ?? null,
                toolCalls: event.tool_calls ?? message.toolCalls ?? [],
                isStreaming: false,
              };
            }
            if (event.type === 'error') {
              return {
                ...message,
                text: event.error ?? 'The tutor could not generate a response.',
                tutorMetrics: event.llm_metrics ?? null,
                isError: true,
                isStreaming: false,
              };
            }
            return message;
          });
        });
        if (event.type === 'done' || event.type === 'error') setSending(false);
        followLatest();
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [followLatest]);

  const submitTutorRequest = useCallback(
    async (
      requestId: string,
      userText: string,
      images: string[],
      displayText?: string,
      isRetry = false,
      requestKind: 'chat' | 'practice_suggestions' = 'chat',
      hotkeyImages: string[] = [],
      screenContext?: string,
    ) => {
      setSending(true);
      scrollToBottom();
      let requestSessionId = sessionIdRef.current;
      if (!requestSessionId) {
        const ensured = await window.electron?.ipcRenderer.invoke('ensure-chat-conversation')
          .catch((error: Error) => ({ error: error.message }));
        if (typeof ensured?.sessionId === 'string') {
          requestSessionId = ensured.sessionId;
          sessionIdRef.current = requestSessionId;
        } else if (ensured?.error) {
          setMessages((current) => current.map((message) => message.requestId === requestId
            ? { ...message, text: ensured.error, isError: true, isStreaming: false }
            : message));
          setSending(false);
          return;
        }
      }
      const res = await window.electron?.ipcRenderer
        .invoke('send-chat-message', {
          requestId,
          sessionId: requestSessionId,
          userText,
          displayText,
          isRetry,
          images,
          requestKind,
          hotkeyImages,
          screenContext,
        })
        .catch((error: Error) => ({ error: error.message }));
      if (sessionIdRef.current !== requestSessionId) return;
      const r = res as
        | {
            streamed?: boolean;
            guidance?: string;
            error?: string;
            observerMetrics?: LLMCallMetrics | null;
            tutorMetrics?: LLMCallMetrics | null;
            toolCalls?: TutorToolCall[];
          }
        | undefined;
      // Compatibility with older main processes and a fallback if IPC fails
      // before a stream event can be delivered.
      if (!r?.streamed && (r?.guidance !== undefined || r?.error)) {
        setMessages((current) =>
          current.map((message) =>
            message.requestId === requestId
              ? {
                  ...message,
                  text: r.error ?? r.guidance ?? '',
                  isError: Boolean(r.error),
                  isStreaming: false,
                  id: r.error ? undefined : makeMessageId(),
                  ts: r.error ? undefined : Date.now(),
                  observerMetrics: r.observerMetrics ?? null,
                  tutorMetrics: r.tutorMetrics ?? null,
                  toolCalls: r.toolCalls ?? [],
                }
              : message,
          ),
        );
        setSending(false);
      }
      followLatest();
    },
    [scrollToBottom, followLatest],
  );

  const submitAudioRequest = useCallback(
    async (requestId: string, audioData: string) => {
      setSending(true);
      scrollToBottom();
      const requestSessionId = sessionIdRef.current;
      const res = await window.electron?.ipcRenderer
        .invoke('send-audio-message', {
          requestId,
          sessionId: requestSessionId,
          audioData,
        })
        .catch((error: Error) => ({ error: error.message }));
      if (sessionIdRef.current !== requestSessionId) return;
      const result = res as
        | {
            streamed?: boolean;
            error?: string;
          }
        | undefined;
      if (!result?.streamed && result?.error) {
        setMessages((current) =>
          current.map((message) =>
            message.requestId === requestId
              ? {
                  ...message,
                  text: result.error ?? 'The audio tutor could not respond.',
                  isError: true,
                  isStreaming: false,
                }
              : message,
          ),
        );
        setSending(false);
      }
      followLatest();
    },
    [scrollToBottom, followLatest],
  );

  const sendVoiceMessage = useCallback(
    async (audioData: string) => {
      const requestId = makeMessageId();
      setMessages((current) => [
        ...current,
        {
          role: 'user',
          text: '🎤 Voice message',
          requestId: `${requestId}:user`,
        },
        {
          role: 'tutor',
          text: '',
          requestId,
          isStreaming: true,
          retryRequestKind: 'chat',
          toolCalls: [],
        },
      ]);
      await submitAudioRequest(requestId, audioData);
    },
    [submitAudioRequest],
  );

  // Core send: append the user turn and an empty tutor turn immediately. The
  // latter is filled by chat-stream-event updates while the IPC request runs.
  const sendMessage = useCallback(
    async (
      text: string,
      images: string[],
      hotkeyImages: string[] = [],
      requestKind: 'chat' | 'practice_suggestions' = 'chat',
    ) => {
      const trimmed = text.trim();
      if (!trimmed && images.length === 0) return;
      if (images.length === 0 && requestKind === 'chat' && await onboarding.respond(trimmed)) return;
      const requestId = makeMessageId();
      const pendingContext = pendingContextRef.current;
      const conversationContext = onboarding.active && runnerState?.tour === 'meet'
        ? `The user is in their first Coco conversation. Answer their question briefly and naturally. This walkthrough creates a fixed running-game starter, and ends as soon as the game passes validation. Playing and editing are optional. Do not offer arbitrary starter genres or promise that a guessing game or other custom starter will be created. A typed build request and Workspace folder selection are both needed, in either order. Actual current state: ${JSON.stringify({folderSelected: Boolean(runnerState.selectedStarterDirectory), buildStatus: runnerState.starterBuild ?? 'not requested'})}. Never claim a folder was selected or a build started based only on the user's words. Do not claim to be building unless the actual buildStatus is building. If a folder is already selected, do not ask them to select it again. If the build has not been requested, invite them to type “Let’s build a game”. Do not create or modify files during this introduction; the onboarding controller handles the starter. Do not repeat a list of interface controls; explain a control only when relevant to the question. Do not require a tour, quiz, or Agent 101.`
        : null;
      const userText = conversationContext
        ? `${conversationContext}\n\nUser: ${trimmed}`
        : pendingContext
        ? `${pendingContext}\n\nThe user now says:\n${trimmed}`
        : trimmed;
      const screenContext = pendingScreenContextRef.current ?? undefined;
      setMessages((m) => [
        ...m,
        {
          role: 'user',
          text: trimmed,
          images,
          screenContext,
          requestId: `${requestId}:user`,
        },
        {
          role: 'tutor',
          text: '',
          requestId,
          isStreaming: true,
          toolCalls: [],
          retryText: userText,
          retryImages: images,
          retryRequestKind: requestKind,
          retryHotkeyImages: hotkeyImages,
        },
      ]);
      pendingContextRef.current = null;
      setPendingContextLabel(null);
      setDiscussingSuggestion(false);
      setPendingScreenContext(null);
      await Promise.all([
        submitTutorRequest(
          requestId,
          userText,
          images,
          trimmed,
          false,
          requestKind,
          hotkeyImages,
          screenContext,
        ),
        toolSession && requestKind === 'chat'
          ? sendPeer(userText, images, trimmed, hotkeyImages, screenContext)
          : Promise.resolve(),
      ]);
    },
    [submitTutorRequest, setPendingScreenContext, toolSession, sendPeer, onboarding.respond, onboarding.active, runnerState?.tour, runnerState?.starterBuild, runnerState?.selectedStarterDirectory],
  );

  const retryMessage = useCallback(
    async (message: ChatMessage) => {
      if (sending || startingNewSession || message.retryText === undefined)
        return;
      const previousRequestId = message.requestId;
      const requestId = makeMessageId();
      // Saved conversations don't keep retry images; reuse the user turn's.
      const messageIndex = messagesRef.current.indexOf(message);
      const askedWith =
        messageIndex > 0 ? messagesRef.current[messageIndex - 1] : undefined;
      const images =
        message.retryImages ??
        (askedWith?.role === 'user' ? askedWith.images : undefined) ??
        [];
      const hotkeyImages = message.retryHotkeyImages ?? [];
      const screenContext =
        askedWith?.role === 'user' ? askedWith.screenContext : undefined;
      setMessages((current) =>
        current.map((item) =>
          item.requestId === previousRequestId
            ? {
                ...item,
                text: '',
                requestId,
                isError: false,
                isStreaming: true,
                toolCalls: [],
                activity: undefined,
                stopped: false,
              }
            : item,
        ),
      );
      await submitTutorRequest(
        requestId,
        message.retryText,
        images,
        undefined,
        true,
        message.retryRequestKind ?? 'chat',
        hotkeyImages,
        screenContext,
      );
    },
    [sending, startingNewSession, submitTutorRequest],
  );

  const [replyToReveal, setReplyToReveal] = useState<string | null>(null);
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'reveal-agent-reply',
      (data: any) => {
        const conversation = data?.conversation as
          | SavedConversation
          | undefined;
        if (!conversation?.sessionId || !data?.requestId) return;
        setActivePage('chat');
        setShowSettings(false);
        setShowHistory(false);
        if (conversation.sessionId === sessionIdRef.current) {
          setReviewing(null);
          setReplyToReveal(data.requestId);
        } else {
          resumeConversation(conversation)
            .then(() => setReplyToReveal(data.requestId))
            .catch((error) => setUnderstandingError(error.message));
        }
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);
  useEffect(() => {
    if (!replyToReveal) return undefined;
    const frame = requestAnimationFrame(() => {
      const message = Array.from(
        listRef.current?.querySelectorAll<HTMLElement>('[data-request-id]') ??
          [],
      ).find((element) => element.dataset.requestId === replyToReveal);
      if (message) {
        message.scrollIntoView({ block: 'start' });
        setReplyToReveal(null);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [replyToReveal, reviewing, messages]);

  // Session context from main. A new sessionId resets the conversation.
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'session-init',
      (data: any) => {
        const { sessionId, problemStatement, tutorModelId, preserveDraft, initialPage } =
          (data ?? {}) as {
            sessionId?: string;
            preserveDraft?: boolean;
            problemStatement?: string;
            tutorModelId?: string;
            initialPage?: 'tasks';
          };
        if (tutorModelId) setCurrentTutorModelId(tutorModelId);
        if (sessionId) closedTabIds.current.delete(sessionId);
        if (sessionId && sessionId !== sessionIdRef.current) {
          void rememberCurrentConversation().catch(() => {});
          sessionIdRef.current = sessionId;
          setMessages([]);
          setRatings({});
          if (!preserveDraft) {
            restoreDraft(sessionId);
          }
          setSending(false);
          window.electron?.ipcRenderer
            .invoke('get-chat-conversations', { includeQuests: true })
            .then((saved: unknown) => {
              if (sessionIdRef.current !== sessionId || !Array.isArray(saved)) {
                return;
              }
              const conversation = (saved as SavedConversation[]).find(
                (candidate) => candidate.sessionId === sessionId,
              );
              if (!conversation) return;
              const savedSuggestionIds = new Set(
                conversation.messages
                  .map((m) => m.suggestion?.observationId)
                  .filter(Boolean),
              );
              setMessages((current) =>
                current.length === 0
                  ? conversation.messages
                  : [
                      ...conversation.messages.map(savedMessage => {
                        const live = savedMessage.id?.startsWith('onboarding-')
                          ? current.find(item => item.id === savedMessage.id) : undefined;
                        return live ? preserveOnboardingAnimation(live, {...savedMessage, text: live.text}) : savedMessage;
                      }),
                      // A suggestion delivered before the restore finished may
                      // already be in the saved copy.
                      ...current.filter(
                        (m) =>
                          (!m.id || !conversation.messages.some(savedMessage => savedMessage.id === m.id)) &&
                          (!m.suggestion?.observationId || !savedSuggestionIds.has(m.suggestion.observationId)),
                      ),
                    ],
              );
              // A reply started before this window opened is still streaming;
              // its remaining events update the restored message in place.
              if (conversation.messages.some((m) => m.isStreaming)) {
                setSending(true);
              }
              setProblem(
                problemStatement?.trim()
                  ? problemStatement
                  : conversation.problem,
              );
            })
            .catch(() => {});
        }
        setProblem(problemStatement ?? '');
        setActivePage(initialPage ?? 'chat');
        setShowSettings(false);
        setReviewing(null);
        setShowHistory(false);
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [rememberCurrentConversation, restoreDraft]);

  // Keep chat context and the selected model in sync with the saved profile.
  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return undefined;
    ipc
      .invoke('get-model-configuration')
      .then((config: any) => {
        setCurrentTutorModelId(
          (current) => current || config?.defaultTutorId || '',
        );
        return undefined;
      })
      .catch(() => {});

    Promise.all([ipc.invoke('get-profile'), ipc.invoke('get-supported-modes')])
      .then(([p, configuredModes]: any[]) => {
        const nextModes = normalizeSupportedModes(configuredModes);
        const savedScenario =
          typeof p?.tutorScenario === 'string' ? p.tutorScenario : '';
        const nextScenario = nextModes.includes(savedScenario as AgentModeId)
          ? savedScenario
          : defaultMode(nextModes);
        const next = {
          scenario: nextScenario,
          aiTools: Array.isArray(p?.aiTools) ? p.aiTools : [],
          hideAvatar: p?.hideAvatar === true,
        };
        setProfile(next);
        setEditHideAvatar(next.hideAvatar);
        return undefined;
      })
      .catch(() => {});
    return undefined;
  }, []);

  const updateAvatarVisibility = async (hideAvatar: boolean) => {
    if (avatarSaving) return;
    const previousValue = editHideAvatar;
    setEditHideAvatar(hideAvatar);
    setAvatarSaving(true);
    setAvatarSaveError('');
    try {
      const result = await window.electron?.ipcRenderer.invoke(
        'update-avatar-visibility',
        { hideAvatar },
      );
      if (!(result as { success?: boolean })?.success) {
        throw new Error(
          (result as { error?: string })?.error ||
            'Could not update desktop avatar visibility.',
        );
      }
      setProfile((current) => ({ ...current, hideAvatar }));
    } catch (error) {
      setEditHideAvatar(previousValue);
      setAvatarSaveError(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setAvatarSaving(false);
    }
  };

  // Load the agent memory whenever the Settings panel is opened.
  useEffect(() => {
    if (!showSettings) return;
    void refreshSystemPermissions();
    window.electron?.ipcRenderer
      .invoke('get-memory')
      .then((r: any) => {
        const mem = String(r?.memory ?? '');
        setMemoryDraft(mem);
        setMemoryLoaded(mem);
      })
      .catch(() => {});
  }, [refreshSystemPermissions, showSettings]);

  useEffect(
    () => subscribeCocoSleepMode(applyCocoSleepMode),
    [applyCocoSleepMode],
  );

  useEffect(() => {
    if (studyAccess !== true || !cocoSleepModeKnown || cocoSleeping) return undefined;
    void refreshServiceHealth();
    const interval = window.setInterval(() => {
      void refreshServiceHealth();
    }, 30000);
    return () => window.clearInterval(interval);
  }, [studyAccess, showSettings, cocoSleepModeKnown, cocoSleeping, refreshServiceHealth]);
  const healthStillConnecting = Boolean(serviceHealth && [serviceHealth.sensing,serviceHealth.tutor].some(health=>!health.connected||health.modelAssessment?.status==='connecting'));
  useEffect(()=>{
    if (!showSettings || !healthStillConnecting || healthLoading || cocoSleeping) return undefined;
    const retry=window.setTimeout(()=>void refreshServiceHealth(),2000);
    return ()=>window.clearTimeout(retry);
  },[showSettings,healthStillConnecting,healthLoading,cocoSleeping,refreshServiceHealth,serviceHealth]);

  useEffect(() => {
    const applySettings = (value: unknown) => {
      const settings = value as Partial<WakeWordSettingsInfo> | undefined;
      if (typeof settings?.enabled === 'boolean') {
        setWakeWordEnabled(settings.enabled);
      }
      if (settings?.status) setWakeWordStatus(settings.status);
      setWakeWordDetail(settings?.detail ?? '');
    };
    window.electron?.ipcRenderer
      .invoke('get-wake-word-settings')
      .then(applySettings)
      .catch(() => {});
    const removeSettingsListener = window.electron?.ipcRenderer.on(
      'wake-word-settings-changed',
      applySettings,
    );
    const removeStatusListener = window.electron?.ipcRenderer.on(
      'wake-word-status',
      (value: unknown) => {
        const status = value as Partial<WakeWordSettingsInfo> | undefined;
        if (status?.status) setWakeWordStatus(status.status);
        setWakeWordDetail(status?.detail ?? '');
      },
    );
    const removeDetectionListener = window.electron?.ipcRenderer.on(
      'wake-word-detected',
      (value: unknown) => {
        const detection = value as { id?: unknown } | undefined;
        if (typeof detection?.id === 'number') {
          window.electron?.ipcRenderer.sendMessage('wake-word-detection-ack', {
            id: detection.id,
          });
        }
        if (wakeDetectionInProgressRef.current) return;
        wakeDetectionInProgressRef.current = true;
        handleVoiceClickRef.current(true).finally(() => {
          wakeDetectionInProgressRef.current = false;
        });
      },
    );
    const removeCaptureStatusListener = window.electron?.ipcRenderer.on(
      'wake-word-capture-status',
      (value: unknown) => {
        const capture = value as
          | {
              state?: unknown;
              detail?: unknown;
            }
          | undefined;
        if (capture?.state === 'error') {
          setWakeWordCaptureError(
            typeof capture.detail === 'string'
              ? capture.detail
              : 'Microphone capture failed.',
          );
        } else if (capture?.state === 'active') {
          setWakeWordCaptureError('');
        }
      },
    );
    return () => {
      if (typeof removeSettingsListener === 'function')
        removeSettingsListener();
      if (typeof removeStatusListener === 'function') removeStatusListener();
      if (typeof removeDetectionListener === 'function')
        removeDetectionListener();
      if (typeof removeCaptureStatusListener === 'function') {
        removeCaptureStatusListener();
      }
    };
  }, []);

  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'open-chat-settings',
      () => {
        setShowHistory(false);
        setReviewing(null);
        setShowSettings(true);
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);

  useEffect(() => {
    if (showSettings) {
      setActivePage('settings');
      setExpanded(true);
      window.electron?.ipcRenderer.sendMessage('toggle-float-window', {
        expanded: true,
      });
    }
  }, [showSettings]);
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'open-training-panel',
      (value: unknown) => {
        const payload = value as { onboardingComplete?: boolean; sessionId?: string } | null;
        if (payload?.onboardingComplete && payload.sessionId) {
          // Older main processes may send this event; completion adds no extra tour.
          return;
        }

        setTrainingRefreshKey((value) => value + 1);
        setShowSettings(false);
        setShowHistory(false);
        setActivePage('tasks');
        setExpanded(true);
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);

  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on('getting-started-chat-invite', (value: unknown) => {
      const articleId = (value as { articleId?: unknown } | null)?.articleId;
      setChatInviteArticleId(typeof articleId === 'string' ? articleId : null);
    });
    return () => { if (typeof cleanup === 'function') cleanup(); };
  }, []);

  const saveMemory = async () => {
    const res = await window.electron?.ipcRenderer.invoke('save-memory', {
      memory: memoryDraft,
    });
    if ((res as { success?: boolean })?.success) {
      setMemoryLoaded(memoryDraft);
      setMemoryFlash(true);
      setTimeout(() => setMemoryFlash(false), 1500);
    }
  };
  const memoryDirty = memoryDraft !== memoryLoaded;

  // Context from proactive support. Ordinary "Help me with this" requests are
  // sent immediately; "Ask Coco about it" stages context for the next message.
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'help-request',
      (data: any) => {
        const {
          rawObservation,
          phrase,
          label,
          deferUntilUserMessage,
          draft,
          suggestion,
          screenObservation,
        } = (data ?? {}) as {
          rawObservation?: string;
          phrase?: string;
          label?: string;
          deferUntilUserMessage?: boolean;
          draft?: string;
          suggestion?: ChatSuggestion;
          screenObservation?: string;
        };
        const seed = (rawObservation || phrase || '').trim();
        const screenContext = screenObservation?.trim();
        if (screenContext) setPendingScreenContext(screenContext);
        if (seed || draft || screenContext) {
          setActivePage('chat');
          setShowSettings(false);
        }
        if (draft) setInput(draft);
        if (seed && !deferUntilUserMessage && sending) {
          // Coco is still replying, so this can't go out yet. Leave it in the
          // message box for the user to send, rather than as hidden context.
          setInput(seed);
          setComposerFocusRequest((n) => n + 1);
          return;
        }
        if (seed && deferUntilUserMessage) {
          pendingContextRef.current = seed;
          if (suggestion) {
            // Continue from the suggestion the user just read. Its context is
            // still sent with their first message.
            const { observationId } = suggestion;
            setMessages((current) =>
              observationId &&
              current.some((m) => m.suggestion?.observationId === observationId)
                ? current.map((m) =>
                    m.suggestion?.observationId === observationId
                      ? { ...m, folded: false }
                      : m,
                  )
                : [...current, suggestionMessage(suggestion, false)],
            );
            setPendingContextLabel(null);
            setDiscussingSuggestion(true);
            setComposerFocusRequest((n) => n + 1);
            scrollToBottom();
            return;
          }
          setPendingContextLabel(
            (phrase || label || 'Tutor suggestion').trim(),
          );
          return;
        }
        if (seed) sendMessage(seed, []);
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [sendMessage, sending, scrollToBottom, setPendingScreenContext]);

  // Proactive suggestions from main arrive as Coco messages: unfolded when the
  // chat was open, folded when they first appeared as a pop-up. "Chat about
  // it" on that pop-up reveals the folded copy.
  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    const cleanupAdd = ipc?.on('chat-suggestion', (data: any) => {
      const { suggestion, folded } = (data ?? {}) as {
        suggestion?: ChatSuggestion;
        folded?: boolean;
      };
      if (!suggestion) return;
      setMessages((current) =>
        suggestion.observationId &&
        current.some(
          (m) => m.suggestion?.observationId === suggestion.observationId,
        )
          ? current
          : [...current, suggestionMessage(suggestion, folded === true)],
      );
      if (!folded) followLatest();
    });
    const cleanupReveal = ipc?.on('reveal-chat-suggestion', (data: any) => {
      const { observationId, suggestion } = (data ?? {}) as {
        observationId?: string;
        suggestion?: ChatSuggestion;
      };
      if (!observationId) return;
      setActivePage('chat');
      setShowSettings(false);
      setReviewing(null);
      setShowHistory(false);
      setMessages((current) => {
        if (
          current.some((m) => m.suggestion?.observationId === observationId)
        ) {
          return current.map((m) =>
            m.suggestion?.observationId === observationId
              ? { ...m, folded: false }
              : m,
          );
        }
        // This chat window never received it (e.g. it was recreated).
        return suggestion
          ? [...current, suggestionMessage(suggestion, false)]
          : current;
      });
      scrollToBottom();
    });
    return () => {
      if (typeof cleanupAdd === 'function') cleanupAdd();
      if (typeof cleanupReveal === 'function') cleanupReveal();
    };
  }, [scrollToBottom, followLatest]);

  const toggleSuggestionFold = (target: ChatMessage) => {
    const flip = (list: ChatMessage[]) =>
      list.map((m) => (m === target ? { ...m, folded: !m.folded } : m));
    if (reviewing) {
      setReviewing({ ...reviewing, messages: flip(reviewing.messages) });
    } else {
      setMessages(flip);
    }
  };

  // Configured screenshot shortcut → preview thumbnail in the
  // input bar, reusing the same pending-image strip that paste drives.
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'hotkey-capture',
      (data: any) => {
        const url = (data ?? {}).imageDataUrl as string | undefined;
        if (url) {
          setActivePage('chat');
          setShowSettings(false);
          pendingHotkeyImagesRef.current.add(url);
          setPendingImages((prev) => [...prev, url]);
        }
      },
    );
    // Tell main the listener is live so it can flush any capture that arrived
    // while this window was still loading (e.g. the hot key just opened it).
    window.electron?.ipcRenderer.sendMessage('hotkey-capture-ready');
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);

  // The full-screen annotator sends back a flattened PNG. Replace the original
  // pending capture while retaining its hot-key provenance for the tutor.
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on(
      'image-annotation-saved',
      (data: any) => {
        const original = (data ?? {}).originalImageDataUrl as
          | string
          | undefined;
        const annotated = (data ?? {}).imageDataUrl as string | undefined;
        if (
          !original ||
          !annotated?.startsWith('data:image/') ||
          !pendingHotkeyImagesRef.current.has(original)
        ) {
          return;
        }
        pendingHotkeyImagesRef.current.delete(original);
        pendingHotkeyImagesRef.current.add(annotated);
        setPendingImages((current) =>
          current.map((image) => (image === original ? annotated : image)),
        );
      },
    );
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, []);

  // The whole chat panel accepts dropped files; ChatComposer handles them.
  const [chatPanelEl, setChatPanelEl] = useState<HTMLDivElement | null>(null);

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (it.type.startsWith('image/')) {
        const file = it.getAsFile();
        if (!file) continue;
        const reader = new FileReader();
        reader.onload = () =>
          setPendingImages((prev) => [...prev, String(reader.result)]);
        reader.readAsDataURL(file);
      }
    }
  };

  const resumeConversation = async (conversation: SavedConversation) => {
    await rememberCurrentConversation();
    const result = await window.electron?.ipcRenderer.invoke(
      'resume-chat-conversation',
      { sessionId: conversation.sessionId },
    );
    if (!result?.success) {
      throw new Error(result?.error || 'Could not restore this conversation.');
    }
    sessionIdRef.current = conversation.sessionId;
    closedTabIds.current.delete(conversation.sessionId);
    restoreDraft(conversation.sessionId);
    setProblem(conversation.problem);
    const restored =
      (result.conversation as SavedConversation | undefined) ?? conversation;
    setOpenTabs(tabs => tabs.some(tab => tab.sessionId === restored.sessionId)
      ? tabs.map(tab => tab.sessionId === restored.sessionId ? restored : tab)
      : [...tabs, restored]);
    setMessages(restored.messages);
    setSending(restored.messages.some((message) => message.isStreaming));
    setCurrentTutorModelId(
      result.tutorModelId || conversation.tutorModelId || currentTutorModelId,
    );
    setRatings({});
    setReviewing(null);
    setShowHistory(false);
  };

  const selectConversationTab = async (conversation: SavedConversation) => {
    if (switchingConversationRef.current || startingNewSession || checkingUnderstanding || voiceState !== 'idle') return;
    if (conversation.sessionId === sessionIdRef.current && !closedTabIds.current.has(conversation.sessionId)) {
      setReviewing(null);
      return;
    }
    switchingConversationRef.current = true;
    setSwitchingConversation(true);
    setUnderstandingError('');
    try {
      await resumeConversation(conversation);
      setActivePage('chat');
      setShowSettings(false);
    } catch (error) {
      setUnderstandingError(error instanceof Error ? error.message : 'Could not switch conversations.');
    } finally {
      switchingConversationRef.current = false;
      setSwitchingConversation(false);
    }
  };

  // Split screen: Coco-built content (game, HTML pages, understanding checks)
  // opens in a pane beside the chat instead of a separate window.
  const [sidePanel, setSidePanel] = useState<SidePanelContent | null>(null);
  const [sidePanelWidth, setSidePanelWidth] = useState(0.5);
  const autoOpenedGameFor = useRef<string | null>(null);
  const openSidePanel = useCallback((content: SidePanelContent) => {
    setSidePanel(content);
    setExpanded((wasExpanded) => {
      if (!wasExpanded) window.electron?.ipcRenderer.sendMessage('toggle-float-window', { expanded: true });
      return true;
    });
  }, []);
  const closeSidePanel = useCallback(() => {
    setSidePanel((current) => {
      // Closing an unanswered check counts as skipping it, like the old window's ×.
      if (current?.kind === 'check') {
        window.electron?.ipcRenderer.sendMessage('session-recap-done', { quizSkipped: true, quizAnswered: false });
      }
      return null;
    });
  }, []);
  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return undefined;
    const offInit = ipc.on('session-recap-init', (payload: unknown) => {
      if ((payload as { mode?: unknown } | null)?.mode !== 'check') return;
      openSidePanel({ kind: 'check', recap: { mode: 'check', loading: true, data: null, error: false } });
    });
    const offData = ipc.on('session-recap-data', (payload: unknown) => {
      const result = (payload ?? {}) as { data?: unknown; error?: unknown };
      setSidePanel((current) => current?.kind === 'check' ? {
        kind: 'check',
        recap: {
          mode: 'check',
          loading: false,
          data: (result.data ?? null) as import('../../shared/understanding-check').UnderstandingRecap | null,
          error: Boolean(result.error) || !result.data,
        },
      } : current);
    });
    return () => {
      if (typeof offInit === 'function') offInit();
      if (typeof offData === 'function') offData();
    };
  }, [openSidePanel]);
  const tutorialDone = runnerState?.sessionId === viewedConversationId &&
    runnerState?.starterBuild === 'ready' && runnerState.tour === 'finished' &&
    runnerState.firstSessionEnded === true;
  const runnerGameReady = Boolean(runnerState && runnerState.sessionId === viewedConversationId &&
    (runnerState.starterBuild === 'ready' ||
      (runnerState.tour !== 'meet' && runnerState.tour !== 'finished' && runnerState.tour !== 'skipped')));
  useEffect(() => {
    // Show the finished game beside the chat once, without fighting a user who closed it.
    if (!runnerGameReady || !runnerState || autoOpenedGameFor.current === runnerState.sessionId) return;
    autoOpenedGameFor.current = runnerState.sessionId;
    openSidePanel({ kind: 'game' });
  }, [runnerGameReady, runnerState, openSidePanel]);
  // The game pane belongs to the game's conversation; other tabs hide it.
  const visibleSidePanel = sidePanel?.kind === 'game' && runnerState?.sessionId !== viewedConversationId ? null : sidePanel;

  const closeConversationTab = async (sessionId: string) => {
    if (runnerState?.sessionId === sessionId && runnerState.tour === 'meet') {
      setUnderstandingError('Finish your first game before closing this chat.');
      return;
    }
    if (switchingConversationRef.current || startingNewSession || checkingUnderstanding || voiceState !== 'idle') return;
    const index = openTabs.findIndex(tab => tab.sessionId === sessionId);
    if (index < 0) return;
    switchingConversationRef.current = true;
    setSwitchingConversation(true);
    setUnderstandingError('');
    try {
      if (sessionId === sessionIdRef.current) {
        const adjacent = openTabs[index + 1] ?? openTabs[index - 1];
        if (adjacent) await resumeConversation(adjacent);
        else await rememberCurrentConversation();
      }
      // Closing only changes the tab strip. Saved messages and running replies remain intact.
      closedTabIds.current.add(sessionId);
      setOpenTabs(tabs => tabs.filter(tab => tab.sessionId !== sessionId));
    } catch (error) {
      setUnderstandingError(error instanceof Error ? error.message : 'Could not close this tab.');
    } finally {
      switchingConversationRef.current = false;
      setSwitchingConversation(false);
    }
  };

  useEffect(()=>{
    const off=window.electron?.ipcRenderer.on('runner-retry-request',(value: unknown)=>{
      const payload=value as {sessionId?:string;text?:string};
      if(payload.sessionId===sessionIdRef.current&&payload.text&&!sending)void sendMessage(payload.text,[]);
    });return()=>{if(typeof off==='function')off();};
  },[sendMessage,sending]);
  const handleSend = () => {
    if (
      sending ||
      onboarding.busy ||
      peer.busy ||
      peer.loading ||
      peer.error ||
      startingNewSession ||
      switchingConversationRef.current ||
      checkingUnderstanding
    )
      return;
    const imgs = pendingImages;
    const hotkeyImgs = imgs.filter((src) =>
      pendingHotkeyImagesRef.current.has(src),
    );
    const clearSentHotkeyImages = () => {
      hotkeyImgs.forEach((src) => pendingHotkeyImagesRef.current.delete(src));
    };
    const text = input;
    setInput('');
    setPendingImages([]);
    if (reviewing) {
      const conversation = reviewing;
      setSending(true);
      resumeConversation(conversation)
        .then(() => {
          setSending(false);
          sendMessage(text, imgs, hotkeyImgs);
          clearSentHotkeyImages();
        })
        .catch(() => {
          setInput(text);
          setPendingImages(imgs);
          setSending(false);
        });
      return;
    }
    sendMessage(text, imgs, hotkeyImgs);
    clearSentHotkeyImages();
  };

  const handleVoiceClick = async (fromWakeWord = false) => {
    if (voiceRecorderRef.current) {
      voiceRecorderRef.current.stop();
      return;
    }
    if (fromWakeWord) {
      setActivePage('chat');
      setShowSettings(false);
      setShowHistory(false);
      setReviewing(null);
    }
    const unavailable =
      peer.busy ||
      peer.loading ||
      Boolean(peer.error) ||
      sending ||
      startingNewSession ||
      (!fromWakeWord && reviewing) ||
      voiceState === 'requesting';
    if (unavailable) {
      if (fromWakeWord) {
        await window.electron?.ipcRenderer.invoke(
          'set-wake-word-capture-paused',
          { paused: false },
        );
      }
      return;
    }
    await window.electron?.ipcRenderer.invoke('set-wake-word-capture-paused', {
      paused: true,
    });
    setVoiceError('');
    setVoiceState('requesting');
    let audioData: string | null = null;
    try {
      const recorder = await startVoiceRecorder({
        silenceMs: 2_500,
        maxDurationMs: 30_000,
        onStatus: setVoiceState,
      });
      voiceRecorderRef.current = recorder;
      const recording = await recorder.done;
      audioData = recording.wavBase64;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== 'Voice recording cancelled.') setVoiceError(message);
    } finally {
      voiceRecorderRef.current = null;
      setVoiceState('idle');
      await window.electron?.ipcRenderer.invoke(
        'set-wake-word-capture-paused',
        { paused: false },
      );
    }
    if (audioData) await sendVoiceMessage(audioData);
  };
  handleVoiceClickRef.current = handleVoiceClick;

  const updateWakeWordEnabled = async (enabled: boolean) => {
    if (wakeWordSaving) return;
    setWakeWordSaving(true);
    setWakeWordCaptureError('');
    try {
      const result = (await window.electron?.ipcRenderer.invoke(
        'set-wake-word-settings',
        { enabled },
      )) as
        | ({
            success?: boolean;
            error?: string;
          } & Partial<WakeWordSettingsInfo>)
        | undefined;
      if (!result?.success) {
        throw new Error(result?.error ?? 'Could not update voice activation.');
      }
      setWakeWordEnabled(enabled);
      if (result.status) setWakeWordStatus(result.status);
    } catch (error) {
      setWakeWordCaptureError(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setWakeWordSaving(false);
    }
  };

  const handleNewSession = async () => {
    if (startingNewSession || switchingConversationRef.current || checkingUnderstanding) return;
    setStartingNewSession(true);
    try {
      await rememberCurrentConversation();
      const result = await window.electron?.ipcRenderer.invoke(
        'start-new-chat-session',
        {},
      );
      if (!result?.success)
        setUnderstandingError(
          result?.error || 'Could not start a new conversation.',
        );
    } catch (error) {
      setUnderstandingError(
        error instanceof Error
          ? error.message
          : 'Could not start a new conversation.',
      );
    } finally {
      setStartingNewSession(false);
    }
  };

  const checkSessionId = reviewing?.sessionId ?? sessionIdRef.current;
  const checkingGameIdea = Boolean(runnerState?.sessionId === checkSessionId && ['writing','review'].includes(runnerState?.phase ?? ''));
  useEffect(() => {
    if (checkingGameIdea && activePage === 'chat' && !showSettings)
      void window.electron?.ipcRenderer.invoke('runner-action', {
        sessionId: checkSessionId, action: 'idea-check-suggestion',
      });
  }, [checkingGameIdea, checkSessionId, activePage, showSettings]);
  const handleCheckUnderstanding = async () => {
    if (sending || startingNewSession || checkingUnderstandingRef.current) return;
    checkingUnderstandingRef.current = true;
    setCheckingUnderstanding(true);
    setUnderstandingError('');

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = (await Promise.race([window.electron?.ipcRenderer.invoke(
        'check-understanding',
        { sessionId: checkSessionId },
      ),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('The understanding check took too long. Your draft is safe; please try again.')),55000);})])) as UnderstandingCheckResult | undefined;
      if (!result?.success) {
        setUnderstandingError(
          result?.error || 'Could not open the understanding check.',
        );
      }

    } catch (error) {
      setUnderstandingError(
        error instanceof Error
          ? error.message
          : 'Could not open the understanding check.',
      );
    } finally {
      clearTimeout(timer);
      checkingUnderstandingRef.current = false;
      setCheckingUnderstanding(false);
    }
  };

  const openHistory = async () => {
    setShowHistory(true);
    if (historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(false);
    try {
      const saved = await window.electron?.ipcRenderer.invoke(
        'get-chat-conversations',
        { includeQuests: true, includeEmpty: true },
      );
      setConversations(
        (Array.isArray(saved) ? saved : []).filter(
          (conversation: SavedConversation) =>
            conversation.sessionId !== sessionIdRef.current || closedTabIds.current.has(conversation.sessionId),
        ),
      );
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryLoading(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const canSend =
    !peer.busy &&
    !peer.loading &&
    !peer.error &&
    !sending &&
    !startingNewSession &&
    !switchingConversation &&
    !checkingUnderstanding &&
    voiceState === 'idle' &&
    (input.trim().length > 0 || pendingImages.length > 0);
  const voiceActive = voiceState === 'listening' || voiceState === 'speaking';
  let voiceStatusText = '';
  if (voiceState === 'requesting') {
    voiceStatusText = 'Requesting microphone access…';
  } else if (voiceState === 'speaking') {
    voiceStatusText = 'Listening… Coco will send after you stop speaking.';
  } else if (voiceState === 'listening') {
    voiceStatusText = 'Listening… start speaking, or press stop to send.';
  }
  const visibleMessages = reviewing?.messages ?? messages;
  const hasRunningTool = visibleMessages.some(
    (message) =>
      message.role === 'tutor' &&
      (message.toolCalls?.some((call) => call.status === 'running') ||
        message.activity?.some(
          (item) =>
            (item.kind === 'tool' && item.call.status === 'running') ||
            (item.kind === 'permission' && item.request.status === 'pending'),
        )),
  );

  const tokenChapter = useTokenChapter(
    reviewing?.sessionId ?? sessionIdRef.current,
  );
  const workflowChapter = useWorkflowChapter(
    reviewing?.sessionId ?? sessionIdRef.current,
  );
  const modelChapter = useModelChapter(
    reviewing?.sessionId ?? sessionIdRef.current,
  );
  return (
    <TokenUsageAccess.Provider
      value={Boolean(tokenChapter.completedAt || tokenChapter.session)}
    >
      <DesktopWorkspace
        expanded={expanded}
        chatInvited={Boolean(chatInviteArticleId)}
        guideHighlight={guideHighlight}
        anchoredGuide={anchoredGuide}
        onGuideControlUsed={onControlUsed}
        onExpandedChange={changeExpanded}
        active={
          showSettings
            ? 'settings'
            : activePage === 'settings'
              ? 'chat'
              : activePage
        }
        historyOpen={showHistory}
        onHistoryOpen={() => void openHistory()}
        onHistoryClose={() => setShowHistory(false)}
        onNavigate={(page) => {
          if (page === 'tasks') setTrainingRefreshKey((value) => value + 1);
          setActivePage(page);
          setShowSettings(page === 'settings');
          if (page === 'chat') {
            if (chatInviteArticleId) window.electron?.ipcRenderer.sendMessage('getting-started-open-chat', { articleId: chatInviteArticleId, phase: 'chat' });
            else if (!sessionIdRef.current) window.electron?.ipcRenderer.sendMessage('open-main-window');
          }
          if (page !== 'chat') {
            setShowHistory(false);
            changeExpanded(true);
          }
        }}
        history={
          <ConversationSidebar
            conversations={conversations}
            loading={historyLoading}
            error={historyError}
            selectedId={reviewing?.sessionId}
            onRetry={() => {
              setShowHistory(false);
              void openHistory();
            }}
            onCurrent={() => {
              if (checkingUnderstanding) return;
              setReviewing(null);
              setShowHistory(false);
              setShowSettings(false);
              setActivePage('chat');
            }}
            onSelect={(conversation) => {
              void selectConversationTab(conversation);
              setShowHistory(false);
            }}
          />
        }
        details={
          <>
            <div className="workspace-training" hidden={showSettings}>
              <TrainingView
                onOpenConnections={() => setShowSettings('connections')}
                firstGamePending={runnerState?.tour === 'meet'}
                guideLearningStep={guideLearningStep}
                guideHighlight={guideHighlight}
                visible={activePage === 'tasks' && !showSettings}
                refreshKey={trainingRefreshKey}
              />
            </div>
            {showSettings && (
              <SettingsPanel
                initialCategory={settingsPage === 'connections' ? 'connections' : 'general'}
                sections={{
                  general: (
                    <>
                      <AccountSettings />
                      <PreferencesSettings
                        onSleepModeChange={applyCocoSleepMode}
                        {...{
                          editHideAvatar,
                          avatarSaving,
                          updateAvatarVisibility,
                          avatarSaveError,
                          wakeWordSaving,
                          wakeWordEnabled,
                          updateWakeWordEnabled,
                          wakeWordCaptureError,
                          wakeWordStatus,
                          wakeWordDetail,
                          cocoSleeping,
                        }}
                      />
                    </>
                  ),
                  connections: <McpSettings />,
                  memory: (
                    <MemorySettings
                      {...{
                        memoryDraft,
                        setMemoryDraft,
                        memoryDirty,
                        saveMemory,
                        memoryFlash,
                      }}
                    />
                  ),
                  usage:
                    contextUnlocked || tokenChapter.completedAt ? (
                      <TokenUsageSettings />
                    ) : null,
                  health: (
                    <HealthSettings
                      supportPause={supportPause}
                      {...{
                        cocoSleeping,
                        systemPermissionHealth,
                        permissionOpening,
                        openSystemPermission,
                        permissionError,
                        serviceHealth,
                        healthLoading,
                        refreshServiceHealth,
                        healthError,
                      }}
                    />
                  ),
                }}
              />
            )}
          </>
        }
      >
        <ChatHeader
          chatEnabled={studyAccess === true}
          tabs={openTabs.map(tab => {
            const title = conversationTitle(tab.problem, tab.messages, tab.title);
            return {
              sessionId: tab.sessionId,
              title: tab.sessionId === runnerSessionId ? 'Let’s build a game'
                : /^Chapter 1 · Tool|tool.*(quest|training)|tool calling/i.test(tab.problem) ? 'Tool side quest'
                  : title === 'General help session' ? 'New chat' : title,
            };
          })}
          selectedId={viewedConversationId}
          switching={switchingConversation || checkingUnderstanding || voiceState !== 'idle'}
          onSelectTab={id => {
            const tab = openTabs.find(item => item.sessionId === id);
            if (tab) void selectConversationTab(tab);
          }}
          onCloseTab={id => void closeConversationTab(id)}
          {...{
            sending,
            startingNewSession,
            handleNewSession,
            expanded,
            changeExpanded,
          }}
        />

        <SidePanelContext.Provider value={openSidePanel}>
        <div className="chat-split">
        <div id="chat-session-panel" ref={setChatPanelEl} className="chat-drop-zone" role="tabpanel" aria-label="Current chat session" aria-busy={switchingConversation} style={S.contentViewport}>
          <div
            data-testid="chat-scalable-content"
            style={{
              ...S.scalableContent,
              transform: `scale(${contentZoomFactor})`,
              width: `${100 / contentZoomFactor}%`,
              height: `${100 / contentZoomFactor}%`,
            }}
          >
            {studyAccess === true ? currentTabClosed ? (
              <div className="workspace-empty-chat">
                <p>Your chats are saved in history.</p>
                <p>Click New to start a chat, or reopen one from Chat in the sidebar.</p>
              </div>
            ) : (
              <>
                {workflowChapter.session?.savedSkillId && (
                  <WorkflowUnlock
                    key={workflowChapter.session.savedSkillId}
                    session={workflowChapter.session}
                  />
                )}
                {modelChapter.session && (
                  <ModelQuest
                    key={modelChapter.session.sessionId}
                    session={modelChapter.session}
                    completedAt={modelChapter.completedAt}
                    onNewChat={() => {
                      handleNewSession();
                    }}
                  />
                )}
                {!modelChapter.session && (
                  <>
                    <WorkflowTrainingBanner
                      session={workflowChapter.session}
                      busy={
                        sending ||
                        startingNewSession ||
                        checkingUnderstanding ||
                        voiceState !== 'idle'
                      }
                    />
                    <TokenTrainingBanner
                      onSettings={() => {
                        setActivePage('settings');
                        setShowSettings(true);
                      }}
                      session={tokenChapter.session}
                      completedAt={tokenChapter.completedAt}
                      busy={
                        sending ||
                        startingNewSession ||
                        checkingUnderstanding ||
                        voiceState !== 'idle'
                      }
                      onPrompt={(prompt) => {
                        setInput((previous) =>
                          previous.trim()
                            ? `${previous.trim()}\n\n${prompt}`
                            : prompt,
                        );
                        setComposerFocusRequest((value) => value + 1);
                      }}
                    />
                    <ContextTrainingBanner
                      sessionId={reviewing?.sessionId ?? sessionIdRef.current}
                      busy={
                        sending ||
                        startingNewSession ||
                        checkingUnderstanding ||
                        voiceState !== 'idle'
                      }
                      onPrompt={(prompt) => {
                        setInput((previous) =>
                          previous.trim()
                            ? `${previous.trim()}\n\n${prompt}`
                            : prompt,
                        );
                        setComposerFocusRequest((value) => value + 1);
                      }}
                    />
                    <ToolTrainingBanner
                      comparison={Boolean(toolSession)}
                      sessionId={reviewing?.sessionId ?? sessionIdRef.current}
                    />
                    {toolSession ? (
                      <ToolViewerAccess.Provider value>
                        <ChatComparisonLayout
                          panes={[
                            {
                              id: toolSession.sessionId,
                              title:
                                toolSession.mode === 'with'
                                  ? 'With tools'
                                  : 'Without tools',
                              content: (
                                <ChatTranscript
                                  {...{
                                    reviewing,
                                    listRef,
                                    visibleMessages,
                                    sending,
                                    profile,
                                    startingNewSession,
                                    sendMessage,
                                    openImagePreview,
                                    copiedMessageKey,
                                    copyMessage,
                                    toggleSuggestionFold,
                                    retryMessage,
                                    ratings,
                                    rateMessage,
                                    hasRunningTool,
                                    following,
                                    onScroll: handleTranscriptScroll,
                                    onJumpToLatest: scrollToBottom,
                                  }}
                                />
                              ),
                              actions: sending && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const pending = messages.find(
                                      (m) => m.isStreaming,
                                    );
                                    if (pending?.requestId)
                                      void window.electron.ipcRenderer.invoke(
                                        'stop-agent-run',
                                        pending.requestId,
                                      );
                                  }}
                                >
                                  Stop
                                </button>
                              ),
                            },
                            {
                              id: toolSession.peerSessionId,
                              title:
                                toolSession.mode === 'with'
                                  ? 'Without tools'
                                  : 'With tools',
                              actions: peer.busy && (
                                <button
                                  type="button"
                                  onClick={() => void peer.stop()}
                                >
                                  Stop
                                </button>
                              ),
                              content: (
                                <>
                                  {peer.loading && (
                                    <p role="status">Loading conversation…</p>
                                  )}
                                  {peer.error && (
                                    <p role="alert">{peer.error}</p>
                                  )}
                                  <ChatTranscript
                                    reviewing={null}
                                    listRef={peerListRef}
                                    following={peerFollowing}
                                    onScroll={handlePeerScroll}
                                    onJumpToLatest={jumpToPeerLatest}
                                    visibleMessages={peer.messages}
                                    sending={peer.busy}
                                    profile={profile}
                                    startingNewSession={startingNewSession}
                                    sendMessage={sendMessage}
                                    openImagePreview={openImagePreview}
                                    copiedMessageKey={copiedMessageKey}
                                    copyMessage={copyMessage}
                                    toggleSuggestionFold={peer.toggleFold}
                                    retryMessage={peer.retry}
                                    ratings={{}}
                                    rateMessage={() => {}}
                                    allowRatings={false}
                                    hasRunningTool={peer.messages.some((m) =>
                                      m.activity?.some(
                                        (item) =>
                                          item.kind === 'permission' &&
                                          item.request.status === 'pending',
                                      ),
                                    )}
                                  />
                                </>
                              ),
                            },
                          ].sort((a, b) => a.title.localeCompare(b.title))}
                        />
                      </ToolViewerAccess.Provider>
                    ) : (
                      <ChatTranscript
                        hideStarters={runnerState?.sessionId === sessionIdRef.current}
                        afterMessage={message => runnerState?.sessionId === viewedConversationId && message.id === onboardingId('build')
                          ? <details className="first-game-tips">
                              <summary>Optional · Working with an agent</summary>
                              {runnerFourDPages.map(page => <p key={page.title}><strong>{page.title}</strong> {page.text}</p>)}
                            </details>
                          : runnerState?.sessionId === viewedConversationId && message.id === onboardingId('game') && runnerState?.tour !== 'meet'
                          ? <button type="button" className="side-panel-game-note" onClick={() => openSidePanel({ kind: 'game' })}>
                              {sidePanel?.kind === 'game' ? 'Your game is open on the right' : 'Open your game'} <span aria-hidden="true">▸</span>
                            </button> : null}
                        {...{
                          reviewing,
                          listRef,
                          visibleMessages,
                          sending,
                          profile,
                          startingNewSession,
                          sendMessage,
                          openImagePreview,
                          copiedMessageKey,
                          copyMessage,
                          toggleSuggestionFold,
                          retryMessage,
                          ratings,
                          rateMessage,
                          hasRunningTool,
                          following,
                          onScroll: handleTranscriptScroll,
                          onJumpToLatest: scrollToBottom,
                        }}
                      >
                        {onboarding.active && onboarding.error && <p role="alert">{onboarding.error}</p>}
                        <TokenTrainingQuestion
                          key={tokenChapter.session?.sessionId}
                          session={tokenChapter.session}
                          completedAt={tokenChapter.completedAt}
                          busy={
                            sending ||
                            startingNewSession ||
                            checkingUnderstanding ||
                            voiceState !== 'idle'
                          }
                        />
                      </ChatTranscript>
                    )}
                    {tutorialDone ? (
                      <div className="first-game-finished">
                        <span>First session complete</span>
                        <button type="button" disabled={startingNewSession} onClick={() => void handleNewSession()}>Start a new chat</button>
                      </div>
                    ) : <ChatComposer
                      dropZone={chatPanelEl}
                      modelPicker={
                        <TutorModelPicker
                          modelId={currentTutorModelId}
                          onChange={setCurrentTutorModelId}
                          disabled={
                            Boolean(toolSession) ||
                            Boolean(tokenChapter.session) ||
                            sending ||
                            peer.busy ||
                            hasRunningTool ||
                            startingNewSession ||
                            checkingUnderstanding ||
                            Boolean(reviewing)
                          }
                        />
                      }
                      workspaceSessionId={
                        reviewing?.sessionId ?? sessionIdRef.current
                      }
                      agentRunning={
                        peer.busy ||
                        (sending &&
                          messages.some(
                            (m) =>
                              m.isStreaming && m.retryRequestKind === 'chat',
                          ))
                      }
                      stopAgent={async () => {
                        await peer.stop();
                        const pending = messages.find((m) => m.isStreaming);
                        if (pending?.requestId)
                          await window.electron?.ipcRenderer.invoke(
                            'stop-agent-run',
                            pending.requestId,
                          );
                      }}
                      {...{
                        pendingContextLabel,
                        pendingContextRef,
                        setPendingContextLabel,
                        discussingSuggestion,
                        composerFocusRequest,
                        pendingScreenContext,
                        clearPendingScreenContext: () =>
                          setPendingScreenContext(null),
                        pendingImages,
                        openImagePreview,
                        openImageAnnotator,
                        pendingHotkeyImagesRef,
                        setPendingImages,
                        understandingError,
                        sending,
                        voiceState,
                        input,
                        setInput,
                        onPaste,
                        onKeyDown,
                        voiceActive,
                        startingNewSession,
                        reviewing,
                        handleVoiceClick,
                        profile,
                        checkingUnderstanding,
                        handleCheckUnderstanding,
                        canSend,
                        handleSend,
                        voiceStatusText,
                        voiceError,
                      }}
                      sending={sending || peer.busy || peer.loading}
                    />}
                  </>
                )}
              </>
            ) : (
              <div className="workspace-locked">
                {studyAccess === null
                  ? 'Checking study access…'
                  : 'AI tutoring is currently unavailable for your account. You can still access your training and messages with other participants.'}
              </div>
            )}
          </div>
        </div>
        {visibleSidePanel && (
          <SidePanel
            content={visibleSidePanel}
            width={sidePanelWidth}
            onResize={setSidePanelWidth}
            onClose={closeSidePanel}
            game={actions => <RunnerGameView key={runnerState?.sessionId} embedded panelActions={actions} visible={activePage === 'chat' && !showSettings} />}
          />
        )}
        </div>
        </SidePanelContext.Provider>
      </DesktopWorkspace>

    </TokenUsageAccess.Provider>
  );
}

export default function SessionChatView() {
  const toolProgress = useToolChapterProgress();
  const contextProgress = useContextChapterProgress();
  return (
    <ToolViewerAccess.Provider value={Boolean(toolProgress.completedAt)}>
      <ContextViewerAccess.Provider
        value={Boolean(contextProgress.completedAt)}
      >
        <SessionChatContent />
      </ContextViewerAccess.Provider>
    </ToolViewerAccess.Provider>
  );
}
