import { useEffect, useState } from 'react';
import SetupShell from './setup/SetupShell';
import WelcomeStep from './onboarding/WelcomeStep';
import NameStep from './onboarding/NameStep';
import PermissionsStep from './onboarding/PermissionsStep';
import VoiceStep from './onboarding/VoiceStep';
import AvatarStep from './onboarding/AvatarStep';
import CaptureShortcutSettings from './chat/CaptureShortcutSettings';
import './OnboardingView.css';

const PAGES = {
  welcome: {
    title: 'Meet Coco, your proactive co-assistant',
    description:
      'A companion that understands your working context and offers help when you need it. Let’s make Coco feel at home.',
  },
  name: {
    title: 'What should Coco call you?',
    description:
      'Start with a name. Make your conversations with Coco a little more personal.',
  },
  permissions: {
    title: 'Permissions & privacy',
    description:
      'Coco needs a few permissions to understand your activity. Here’s what each one does and how your data is used.',
  },
  voice: {
    title: 'Hey Coco',
    description:
      'Start a conversation with your voice. This is optional — choose what feels right for you.',
  },
  hotkey: {
    title: 'Coco, one shortcut away',
    description:
      'Show Coco what you’re working on without switching apps. Choose a shortcut that feels natural, then try it before moving on.',
  },
  avatar: {
    title: 'Ready to go',
    description: 'Choose where to see suggestions. Your first chat is a guided build that ends when your game is ready.',
  },
} as const;
type StepKey = keyof typeof PAGES;

export default function OnboardingView() {
  const [currentKey, setCurrentKey] = useState<StepKey>('welcome');
  const [userName, setUserName] = useState('');
  const [nameError, setNameError] = useState('');
  const [permissionsReady, setPermissionsReady] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [hotkeyReady, setHotkeyReady] = useState(false);
  const [hideAvatar, setHideAvatar] = useState(false);

  useEffect(() => {
    window.electron?.ipcRenderer
      .invoke('get-profile')
      .then((profile: any) => setUserName(String(profile?.userName ?? '')))
      .catch(() => {});
  }, []);

  useEffect(() => {
    window.electron?.ipcRenderer.sendMessage('onboarding-step', currentKey);
    document.getElementById('coco-setup-title')?.focus();
    document.querySelector('.coco-setup-shell')?.scrollTo?.(0, 0);
  }, [currentKey]);

  const stepKeys: StepKey[] = [
    'welcome',
    'name',
    'permissions',
    'voice',
    'hotkey',
    'avatar',
  ];
  const step = stepKeys.indexOf(currentKey);
  const busy = voiceBusy;
  const blocked =
    busy ||
    (currentKey === 'permissions' && !permissionsReady) ||
    (currentKey === 'hotkey' && !hotkeyReady);
  const isLast = step === stepKeys.length - 1;

  const finish = () => {
    window.electron?.ipcRenderer.sendMessage('onboarding-complete', {
      onboardingComplete: true,
      userName: userName.trim(),
      hideAvatar,
      tutorScenario: 'ai_upskilling',
      aiTools: [],
      customSystemPrompt: '',
      completedAt: new Date().toISOString(),
    });
    window.close();
  };

  const handleNext = async () => {
    if (blocked) return;
    if (currentKey === 'name' && !userName.trim()) {
      setNameError('Enter the name you want Coco to use.');
      document.getElementById('ob-user-name')?.focus();
      return;
    }
    if (isLast) finish();
    else setCurrentKey(stepKeys[step + 1]);
  };

  let nextLabel = 'Next';
  if (isLast) nextLabel = 'Start Coco';
  if (busy) nextLabel = 'Saving…';

  return (
    <SetupShell
      label="Getting started"
      title={PAGES[currentKey].title}
      illustration={null}
      description={PAGES[currentKey].description}
      closeLabel="Close setup for now"
      onClose={() =>
        window.electron?.ipcRenderer.sendMessage('hide-onboarding')
      }
      actions={
        <>
          <button
            type="button"
            className="ob-btn ob-btn-primary"
            onClick={handleNext}
            disabled={blocked}
          >
            {nextLabel}
          </button>
          {step > 0 && (
            <button
              type="button"
              className="ob-btn ob-btn-ghost"
              disabled={busy}
              onClick={() => setCurrentKey(stepKeys[step - 1])}
            >
              Back
            </button>
          )}
        </>
      }
      footer={
        <>
          <div className="ob-progress" aria-label="Setup progress">
            {stepKeys.map((key, index) => (
              <span
                key={key}
                className={index === step ? 'active' : ''}
                aria-current={index === step ? 'step' : undefined}
                aria-label={PAGES[key].title}
              />
            ))}
          </div>
          <span>
            {step + 1} / {stepKeys.length}
          </span>
        </>
      }
    >
      {currentKey === 'welcome' && <WelcomeStep />}
      {currentKey === 'name' && (
        <NameStep
          value={userName}
          onChange={(value) => {
            setUserName(value);
            setNameError('');
          }}
          error={nameError}
          onNext={handleNext}
        />
      )}
      {currentKey === 'permissions' && (
        <PermissionsStep routerManaged onReady={setPermissionsReady} />
      )}
      {currentKey === 'voice' && <VoiceStep onBusy={setVoiceBusy} />}
      {currentKey === 'hotkey' && (
        <div className="coco-setup-panel ob-shortcut-panel">
          <CaptureShortcutSettings onReady={setHotkeyReady} />
        </div>
      )}
      {currentKey === 'avatar' && (
        <AvatarStep hidden={hideAvatar} onChange={setHideAvatar} />
      )}
    </SetupShell>
  );
}
