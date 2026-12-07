import cocoIcon from '../../../../assets/icon.png';
import './PermissionGuide.css';

export default function PermissionGuide() {
  const params = new URLSearchParams(window.location.search);
  const canDrag = params.get('drag') === 'true';
  const name = params.get('name');
  const pane = params.get('target') === 'accessibility' ? 'Accessibility' : 'Screen Recording';
  return (
    <main className="permission-palette">
      <div className="permission-avatar" draggable={canDrag}
        role="img" aria-label={canDrag ? 'Draggable Coco avatar' : 'Coco avatar'}
        onDragStart={(event) => {
          event.preventDefault();
          if (canDrag) window.electron.ipcRenderer.sendMessage('drag-permission-app');
        }}>
        <img src={cocoIcon} alt="" draggable={false} />
        {canDrag && <span className="permission-avatar-grip" aria-hidden="true" />}
      </div>
      <h1>{canDrag ? 'Drag Coco into the list' : 'Add Coco to the list'}</h1>
      {!canDrag && <p>Click + in {pane}, choose {name}, then switch it on.</p>}
    </main>
  );
}
