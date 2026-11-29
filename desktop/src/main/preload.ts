// Disable no-unused-vars, broken for spread args
/* eslint no-unused-vars: off */
import {
  contextBridge,
  ipcRenderer,
  IpcRendererEvent,
  webUtils,
} from 'electron';

export type Channels =
  | 'retry-services'
  | 'runner-retry-request'
  | 'runner-start'
  | 'runner-state'
  | 'runner-state-changed'
  | 'runner-preview'
  | 'runner-action'
  | 'runner-draft'
  | 'learning-tour-progress'
  | 'runner-guide-control-used'
  | 'runner-guide-highlight'
  | 'runner-guide-highlight-ready'
  | 'runner-guide'
  | 'runner-guide-ready'
  | 'runner-open-composer'
  | 'runner-focus-composer'
  | 'runner-chat-view'
  | 'explain-tool-command'
  | 'tool-chapter-progress'
  | 'tool-chapter-progress-changed'
  | 'tool-chapter-start'
  | 'tool-chapter-switch'
  | 'tool-chapter-session'
  | 'chat-window-pin-state'
  | 'get-chat-window-pin-state'
  | 'set-chat-window-pinned'
  | 'avatar-pointer'
  | 'avatar-pointer-position'
  | 'avatar-pointer-drag'
  | 'avatar-bubble-state'
  | 'avatar-bubble-size'
  | 'avatar-bubble-painted'
  | 'avatar-bubble-placement'
  | 'avatar-bubble-pointer'
  | 'avatar-bubble-event'
  | 'avatar-dragging'
  | 'avatar-history-open'
  | 'avatar-history-closed'
  | 'avatar-history-close'
  | 'avatar-history-size'
  | 'avatar-history-painted'
  | 'avatar-history-pointer'
  | 'avatar-history-placement'
  | 'activity-history-changed'
  | 'open-training'
  | 'study-upload-follow-up-assessment-toolkit'
  | 'study-submit-deliverable'
  | 'study-download-submission'
  | 'study-submission-attempts'
  | 'study-grade'
  | 'study-grade-report'
  | 'follow-up-assessment-state'
  | 'follow-up-assessment-start-execution'
  | 'follow-up-assessment-recorder-state'
  | 'follow-up-assessment-recorder-start'
  | 'follow-up-assessment-recorder-pause'
  | 'follow-up-assessment-recorder-resume'
  | 'follow-up-assessment-recorder-captures'
  | 'follow-up-assessment-recorder-remove-capture'
  | 'follow-up-assessment-download-toolkit'
  | 'follow-up-assessment-select-execution-files'
  | 'follow-up-assessment-submit-execution'
  | 'design-course-state'
  | 'design-course-join'
  | 'design-course-reflect'
  | 'design-course-finish'
  | 'study-me'
  | 'study-access'
  | 'study-refresh-access'
  | 'study-start'
  | 'study-complete'
  | 'study-download'
  | 'study-task-materials'
  | 'study-task-submission'
  | 'study-save-reference'
  | 'study-save-references'
  | 'study-upload'
  | 'study-upload-post-assessment-toolkit'
  | 'study-admin-users'
  | 'study-admin-role'
  | 'study-admin-tutoring'
  | 'study-student-mode'
  | 'study-upload-pre-assessment-toolkit'
  | 'pre-assessment-execution-state'
  | 'pre-assessment-start-execution'
  | 'pre-assessment-recorder-state'
  | 'pre-assessment-recorder-start'
  | 'pre-assessment-recorder-pause'
  | 'pre-assessment-recorder-resume'
  | 'pre-assessment-recorder-captures'
  | 'pre-assessment-recorder-remove-capture'
  | 'pre-assessment-download-toolkit'
  | 'pre-assessment-select-execution-files'
  | 'pre-assessment-submit-execution'
  | 'pre-assessment-state'
  | 'pre-assessment-submit'
  | 'post-assessment-state'
  | 'post-assessment-submit-self-efficacy'
  | 'post-assessment-submit-ai-literacy'
  | 'post-assessment-start-execution'
  | 'post-assessment-recorder-state'
  | 'post-assessment-recorder-start'
  | 'post-assessment-recorder-pause'
  | 'post-assessment-recorder-resume'
  | 'post-assessment-recorder-captures'
  | 'post-assessment-recorder-remove-capture'
  | 'post-assessment-download-toolkit'
  | 'post-assessment-select-execution-files'
  | 'post-assessment-submit-execution'
  | 'auth-quit-requested'
  | 'quit-from-auth'
  | 'quit-from-avatar'
  | 'get-system-permissions'
  | 'open-system-permissions'
  | 'social-list-friendships'
  | 'social-request-friend'
  | 'social-accept-friend'
  | 'social-decline-friend'
  | 'social-list-messages'
  | 'social-send-message'
  | 'social-mark-read'
  | 'open-main-window'
  | 'close-main-window'
  | 'notification'
  | 'notification-hover-state'
  | 'notification-response'
  | 'proactive-suggestion-open-state'
  | 'set-notification-expanded'
  | 'fit-notification-height'
  | 'observation-update'
  | 'automatic-suggestion'
  | 'automatic-suggestion-response'
  | 'automatic-suggestion-clear'
  | 'post-assessment-proactive-suppression'
  | 'system-suspend'
  | 'shell-show-item-in-finder'
  | 'download-benchmark-file'
  | 'get-benchmark-files'
  | 'select-directory'
  | 'select-chat-files'
  | 'select-file-or-directory'
  | 'set-user-id'
  | 'auth-signup'
  | 'auth-signin'
  | 'authentication-ui-complete'
  | 'toggle-float-window'
  | 'float-window-state'
  | 'training-panel-visible'
  | 'open-training-panel'
  | 'getting-started-guide'
  | 'getting-started-guide-dismiss'
  | 'getting-started-open-chat'
  | 'getting-started-chat-invite'
  | 'getting-started-open-article'
  | 'get-coco-mascot-data-url'
  | 'getting-started-status'
  | 'getting-started-complete'
  | 'get-chat-content-zoom-factor'
  | 'chat-content-zoom-factor'
  | 'open-chat-settings'
  // Coco's ••• menu, shown in its own window next to the avatar
  | 'open-avatar-menu'
  | 'close-avatar-menu'
  | 'avatar-menu-open'
  | 'avatar-menu-closed'
  | 'avatar-menu-painted'
  | 'avatar-menu-size'
  | 'avatar-menu-action'
  | 'avatar-menu-visibility'
  // Proactive session flow
  | 'session-active'
  | 'session-invite'
  | 'session-invite-clear'
  | 'session-invite-shown'
  | 'session-invite-busy'
  | 'session-invite-revealed'
  | 'session-invite-response'
  | 'session-invite-accepted'
  | 'proactive-session-end-confirmed'
  | 'session-recap-init'
  | 'session-recap-data'
  | 'session-recap-done'
  | 'check-understanding'
  // Local chat (SessionChatView) — session context + user turns
  | 'session-init'
  | 'start-new-chat-session'
  | 'ensure-chat-conversation'
  | 'get-agent-workspace'
  | 'choose-agent-workspace'
  | 'revoke-agent-workspace'
  | 'stop-agent-run'
  | 'context-chapter-progress'
  | 'context-chapter-progress-changed'
  | 'context-chapter-session'
  | 'context-chapter-start'
  | 'token-chapter-start'
  | 'token-chapter-session'
  | 'token-chapter-progress'
  | 'token-chapter-progress-changed'
  | 'token-chapter-answer'
  | 'token-usage'
  | 'workflow-chapter-progress'
  | 'workflow-chapter-progress-changed'
  | 'workflow-chapter-session'
  | 'workflow-chapter-start'
  | 'workflow-chapter-chat'
  | 'workflow-chapter-generate'
  | 'workflow-chapter-edit'
  | 'workflow-chapter-test'
  | 'workflow-chapter-save'
  | 'curated-skills-list'
  | 'curated-skills-reveal'
  | 'model-chapter-progress'
  | 'model-chapter-progress-changed'
  | 'model-chapter-session'
  | 'model-chapter-session-changed'
  | 'model-chapter-start'
  | 'model-chapter-run'
  | 'model-chapter-stop'
  | 'model-chapter-complete'
  | 'mcp-connections'
  | 'get-agent-context-usage'
  | 'get-agent-context'
  | 'answer-agent-question'
  | 'list-command-approvals'
  | 'revoke-command-approval'
  | 'revoke-file-approval'
  | 'answer-agent-permission'
  | 'send-chat-message'
  | 'send-audio-message'
  | 'chat-stream-event'
  | 'get-chat-conversations'
  | 'save-chat-conversation'
  | 'resume-chat-conversation'
  // Hot-key screen capture → preview thumbnail in the chat input bar
  | 'hotkey-capture'
  // Full-display image preview shared by pending and sent chat attachments
  | 'open-image-preview'
  | 'image-preview'
  | 'image-preview-ready'
  | 'close-image-preview'
  | 'save-image-annotation'
  | 'image-annotation-saved'
  | 'open-html-preview'
  | 'html-preview'
  | 'html-preview-ready'
  | 'close-html-preview'
  | 'save-html-preview'
  // Renderer → main: chat's hot-key listener is mounted; flush buffered captures
  | 'hotkey-capture-ready'
  // Onboarding
  | 'onboarding-complete'
  | 'onboarding-step'
  | 'hide-onboarding'
  | 'close-chat-window'
  | 'get-profile'
  | 'get-supported-modes'
  | 'get-model-configuration'
  | 'model-configuration-updated'
  | 'get-llm-router-status'
  | 'get-service-health'
  | 'test-model-connection'
  | 'save-model-configuration'
  | 'set-chat-model'
  // Settings (post-onboarding profile edits)
  | 'save-profile'
  | 'update-settings'
  | 'update-avatar-visibility'
  | 'avatar-visibility-changed'
  // Long-term agent memory (view/edit)
  | 'get-memory'
  | 'save-memory'
  // Observation history
  // Activity panel hydrates persisted history from main on open
  | 'get-activity-history'
  // Persist an observation's proactive-support engagement + revealed content
  | 'activity-support-engaged'
  // Persist support content/rating independently of initial engagement
  | 'activity-support-rated'
  // Renderer asks main to resize the avatar window to fit current content
  // Tier 3: tutor guidance routed to bubble when webapp is hidden
  | 'agent-working'
  | 'agent-work-ended'
  | 'agent-reply-ready'
  | 'view-agent-reply'
  | 'reveal-agent-reply'
  | 'tutor-notification'
  // Tier 2: user clicked "Help me with this" in the bubble
  | 'help-me-with-this'
  | 'open-notification-suggestion'
  // Instant suggestion: fetch the precomputed suggestion for an observation
  | 'get-instant-suggestion'
  // Instant suggestion: act on a revealed suggestion (copy / open tool)
  | 'suggestion-action'
  // Continue a suggestion in Coco's chat or pre-fill its composer
  | 'chat-about-suggestion'
  // Forwarded to webapp renderer to signal a help-request context
  | 'help-request'
  // A shown proactive suggestion added to the chat, and a request to unfold it
  | 'chat-suggestion'
  | 'reveal-chat-suggestion'
  // Explicit user reaction (bubble engage/dismiss) → sensing /feedback
  | 'training-feedback'
  | 'get-coco-sleep-mode'
  | 'set-coco-sleep-mode'
  | 'coco-sleep-mode-changed'
  | 'get-wake-word-settings'
  | 'set-wake-word-settings'
  | 'wake-word-settings-changed'
  | 'wake-word-status'
  | 'wake-word-audio-frame'
  | 'wake-word-detected'
  | 'wake-word-detection-ack'
  | 'onboarding-wake-word-detected'
  | 'set-wake-word-capture-paused'
  | 'wake-word-capture-paused-changed'
  | 'wake-word-capture-status'
  | 'wake-word-capture-renderer-ready'
  | 'wake-word-capture-window-ready';

const electronHandler = {
  platform: process.platform,
  ipcRenderer: {
    sendMessage(channel: Channels, ...args: unknown[]) {
      ipcRenderer.send(channel, ...args);
    },
    on(channel: Channels, func: (...args: unknown[]) => void) {
      const subscription = (_event: IpcRendererEvent, ...args: unknown[]) =>
        func(...args);
      ipcRenderer.on(channel, subscription);

      return () => {
        ipcRenderer.removeListener(channel, subscription);
      };
    },
    once(channel: Channels, func: (...args: unknown[]) => void) {
      ipcRenderer.once(channel, (_event, ...args) => func(...args));
    },
    invoke(channel: Channels, ...args: unknown[]) {
      return ipcRenderer.invoke(channel, ...args);
    },
  },
  webUtils: {
    // Expose webUtils.getPathForFile to get the real file path in the renderer process
    // This is necessary because the File object in the browser/renderer does not expose the full path for security reasons
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
  },
  benchmark: {
    downloadFile: (
      apiUrl: string,
      taskId: string,
      filename: string,
      workspaceDir: string,
    ) =>
      ipcRenderer.invoke('download-benchmark-file', {
        apiUrl,
        taskId,
        filename,
        workspaceDir,
      }),
    getFileList: (apiUrl: string, taskId: string) =>
      ipcRenderer.invoke('get-benchmark-files', { apiUrl, taskId }),
  },
  auth: {
    setUserId: (userId: string) => ipcRenderer.invoke('set-user-id', userId),
  },
  dialog: {
    selectFileOrDirectory: () => ipcRenderer.invoke('select-file-or-directory'),
  },
};

contextBridge.exposeInMainWorld('electron', electronHandler);

export type ElectronHandler = typeof electronHandler;
