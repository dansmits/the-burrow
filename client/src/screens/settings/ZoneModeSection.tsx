/**
 * Settings › Family › Zone mode: how long a cleanup runs, its music and the
 * lines the assistant says (approved mockup var/mockup-tasks-credits.html). It
 * used to sit folded at the foot of the tasks page; now it is its own row.
 */
import { api } from '../../api.ts';
import { ZoneSettingsSection } from '../ZoneSettings.tsx';
import '../../tasks.css';

export const READY: boolean = true;

export function ZoneModeSection() {
  return <div className="tasks-page"><ZoneSettingsSection request={api.tasksRequest} open /></div>;
}
