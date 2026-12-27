import type { CSSProperties } from 'react';
import { useServerStatus } from '../utils/serverStatus';
import { useTagging } from '../utils/tagging';

const box: CSSProperties = {
  position: 'fixed',
  left: 12,
  bottom: 12,
  zIndex: 10000,   // above the full-screen dialogs, where playbooks are edited
  maxWidth: 440,
  padding: '10px 14px',
  borderRadius: 6,
  border: '1px solid #f87171',
  background: '#3b1111',
  color: '#fecaca',
  fontSize: 13,
  lineHeight: 1.45,
  boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
  pointerEvents: 'none',
};

/** Says what is wrong with saving, for as long as it is wrong. */
export default function ServerNotice() {
  const { connection, backupError, conversionError, conversionChangedNothing, unsaved, refused, deleted, removalError, drawingRemovalError, copiesError, oldTagsError, playbookMoveError, databaseError } = useServerStatus();
  const tagging = useTagging(s => s.status);
  const lines: string[] = [];
  if (connection === 'down') lines.push('The server is not running. Start the app with "npm start".');
  if (connection === 'outdated') {
    lines.push('The server is an older version than the app, so no backtest, drawing, EMA or playbook can be saved. Stop it and run "npm start".');
  }
  if (unsaved > 0) {
    lines.push(`${unsaved === 1 ? '1 change is' : `${unsaved} changes are`} not saved. Still trying; keep this page open.`);
  }
  if (refused > 0) {
    lines.push('A backtest, its drawings, an EMA or a playbook was changed in another window, so your changes to it here are not saved. Reload the page to get the latest version.');
  }
  if (deleted > 0) {
    lines.push('A backtest you had open was deleted in another window, so your changes to it are not saved. Reload the page to go back to the list.');
  }
  if (conversionError) {
    lines.push(`Saved trades could not be converted: ${conversionError}. ${conversionChangedNothing ? 'No trade was changed. ' : ''}Until this is fixed, backtests cannot be opened.`);
  }
  if (backupError) lines.push(`Today's backup failed: ${backupError}. Saving still works.`);
  if (removalError) lines.push(`Old trades without a backtest were not all removed: ${removalError} Reload the page to try again.`);
  if (drawingRemovalError) lines.push(`Old drawings without a backtest were not all removed: ${drawingRemovalError} Reload the page to try again.`);
  if (copiesError) lines.push(`This browser's old copies of trades and screenshots were not removed: ${copiesError} Reload the page to try again.`);
  if (oldTagsError) lines.push(`Removing the old tags did not finish: ${oldTagsError} Reload the page to try again.`);
  if (playbookMoveError) lines.push(`This browser's playbooks were not moved to the server: ${playbookMoveError} Reload the page to try again.`);
  if (databaseError) lines.push(`This browser's old database was not removed: ${databaseError} Reload the page to try again.`);
  // While the server is away this is old news.
  if (connection === 'ok' && tagging?.problem) {
    const waiting = tagging.waiting === 0 ? '' : ` ${tagging.waiting === 1 ? '1 note is' : `${tagging.waiting} notes are`} waiting to be tagged.`;
    lines.push(`Notes are not being tagged. ${tagging.problem.message}${waiting}`);
  }
  if (lines.length === 0) return null;
  return (
    <div role="alert" style={box}>
      {lines.map(line => <div key={line}>{line}</div>)}
    </div>
  );
}
