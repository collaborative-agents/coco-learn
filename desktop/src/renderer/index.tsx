import './theme/scrollbars.css';
import './theme/controls.css';
import { createRoot } from 'react-dom/client';
import type { ReactElement } from 'react';
import './global.css';
import App from './App';
import NotificationView from './components/NotificationView';
import ImagePreviewView from './components/ImagePreviewView';
import HtmlPreviewView from './components/HtmlPreviewView';
import TrainingView from './components/TrainingView';
import PermissionGuide from './components/onboarding/PermissionGuide';
import OnboardingView from './components/OnboardingView';
import SessionChatView from './components/SessionChatView';
import SessionRecapView from './components/SessionRecapView';
import AuthView from './components/AuthView';
import WakeWordCaptureView from './components/WakeWordCaptureView';
import AvatarMenuView from './components/AvatarMenuView';
import AvatarBubbleView from './components/AvatarBubbleView';
import RunnerGameView from './components/getting-started/RunnerGameView';
import AvatarHistoryView from './components/AvatarHistoryView';

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);
const view = new URLSearchParams(window.location.search).get('view');

let rendered: ReactElement;
if (view === 'runner-game') {
  rendered = <RunnerGameView />;
} else if (view === 'auth') {
  rendered = <AuthView />;
} else if (view === 'permission-guide') {
  rendered = <PermissionGuide />;
} else if (view === 'onboarding') {
  rendered = <OnboardingView />;
} else if (view === 'notification') {
  rendered = <NotificationView />;
} else if (view === 'training') {
  rendered = <TrainingView />;
} else if (view === 'session') {
  rendered = <SessionChatView />;
} else if (view === 'session-recap') {
  rendered = <SessionRecapView />;
} else if (view === 'image-preview') {
  rendered = <ImagePreviewView />;
} else if (view === 'html-preview') {
  rendered = <HtmlPreviewView />;
} else if (view === 'wake-word-capture') {
  rendered = <WakeWordCaptureView />;
} else if (view === 'avatar-menu') {
  rendered = <AvatarMenuView />;
} else if (view === 'avatar-bubble') {
  rendered = <AvatarBubbleView />;
} else if (view === 'avatar-history') {
  rendered = <AvatarHistoryView />;
} else {
  rendered = <App />;
}

root.render(rendered);
