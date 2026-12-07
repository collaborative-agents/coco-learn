import { useState, type ComponentProps } from 'react';
import VoiceSettings from './VoiceSettings';
import SettingsToggle from './SettingsToggle';
import CaptureShortcutSettings from './CaptureShortcutSettings';
import './Settings.css';

type Props = ComponentProps<typeof VoiceSettings> & {
  editHideAvatar: boolean;
  avatarSaving: boolean;
  updateAvatarVisibility: (hidden: boolean) => Promise<void>;
  avatarSaveError: string;
  cocoSleeping: boolean;
  onSleepModeChange: (sleeping: boolean) => void;
};

export default function PreferencesSettings({
  editHideAvatar,
  avatarSaving,
  updateAvatarVisibility,
  avatarSaveError,
  cocoSleeping,
  onSleepModeChange,
  ...voice
}: Props) {
  const [sensingSaving, setSensingSaving] = useState(false);
  const [sensingError, setSensingError] = useState('');
  const updateScreenUnderstanding = async (enabled: boolean) => {
    setSensingSaving(true);
    setSensingError('');
    try {
      const result = await window.electron?.ipcRenderer.invoke(
        'set-coco-sleep-mode',
        { sleeping: !enabled },
      );
      if (!result?.success || typeof result.sleeping !== 'boolean')
        throw new Error(result?.error || 'Could not update Screen Understanding. Please try again.');
      onSleepModeChange(result.sleeping);
    } catch (error) {
      setSensingError(error instanceof Error ? error.message : 'Could not update Screen Understanding. Please try again.');
    } finally {
      setSensingSaving(false);
    }
  };
  return (
    <section
      className="workspace-settings-section"
      aria-labelledby="preferences-heading"
    >
      <h2 id="preferences-heading" className="settings-heading">
        Screen, voice &amp; desktop avatar
      </h2>
      <div className="settings-screen-understanding">
        <SettingsToggle
          id="screen-understanding"
          title="Screen Understanding"
          description="Let Coco understand your screen and offer proactive suggestions. Turn off to pause sensing; chat and running tasks stay available."
          checked={!cocoSleeping}
          disabled={sensingSaving}
          onChange={updateScreenUnderstanding}
        />
        {sensingSaving && <p role="status" className="settings-note">Applying…</p>}
        {sensingError && <p role="alert" className="settings-error">{sensingError}</p>}
      </div>
      <VoiceSettings
        wakeWordEnabled={voice.wakeWordEnabled}
        wakeWordSaving={voice.wakeWordSaving}
        updateWakeWordEnabled={voice.updateWakeWordEnabled}
        wakeWordCaptureError={voice.wakeWordCaptureError}
        wakeWordStatus={voice.wakeWordStatus}
        wakeWordDetail={voice.wakeWordDetail}
      />
      <CaptureShortcutSettings />
      <div className="settings-avatar">
        <SettingsToggle
          id="show-desktop-avatar"
          title="Desktop avatar"
          description="Show Coco on your desktop. The menu bar icon stays available either way."
          checked={!editHideAvatar}
          disabled={avatarSaving}
          onChange={(shown) => updateAvatarVisibility(!shown)}
        />
        {avatarSaving && (
          <p role="status" className="settings-note">
            Applying…
          </p>
        )}
        {avatarSaveError && (
          <p role="alert" className="settings-error">
            {avatarSaveError}
          </p>
        )}
      </div>
    </section>
  );
}
