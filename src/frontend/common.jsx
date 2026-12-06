// Shared bits for the Trace UI Kit frontends.
import React from 'react';
import { Text, Em } from '@forge/react';

export const STATE = {
  verified: { appearance: 'success', label: 'Verified' },
  failing: { appearance: 'removed', label: 'Failing' },
  untested: { appearance: 'removed', label: 'Untested' },
  pending: { appearance: 'inprogress', label: 'Pending' },
};
export const RESULT = {
  pass: { appearance: 'success', label: 'Pass' },
  fail: { appearance: 'removed', label: 'Fail' },
  'not-run': { appearance: 'default', label: 'Not run' },
};
export const SEVERITY_MESSAGE = { high: 'error', medium: 'warning', low: 'information' };
export const SEVERITY_LOZENGE = { high: 'removed', medium: 'moved', low: 'default' };

/** "6 Dec 2026, 14:05" in the viewer's locale. */
export const formatTime = (iso) => {
  if (!iso) return 'never';
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
};

const TRIGGER_TEXT = {
  'avi:jira:updated:issue': 'an issue update',
  'avi:jira:created:issue': 'a new issue',
  'avi:jira:deleted:issue': 'a deleted issue',
  'avi:jira:created:issuelink': 'a new link',
  'avi:jira:deleted:issuelink': 'a removed link',
};
export const LastChecked = ({ checkedAt, trigger }) => (
  <Text size="small">Last checked {formatTime(checkedAt)}{trigger ? ` (after ${TRIGGER_TEXT[trigger] || trigger})` : ''}</Text>
);

export const Disclaimer = ({ text }) => (
  <Text size="small"><Em>{text}</Em></Text>
);
