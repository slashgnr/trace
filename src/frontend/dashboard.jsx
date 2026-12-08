// Trace project dashboard (UI Kit, jira:projectPage). Audit readiness for the
// whole project without Rovo: score, coverage, gaps and the matrix button.

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Box, Text, Strong, Heading, Lozenge, SectionMessage, ProgressBar, DynamicTable,
  Link, Spinner, Button, LoadingButton, EmptyState, Label, Textfield, HelperMessage, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { STATE, RESULT, SEVERITY_LOZENGE, LastChecked, Disclaimer } from './common.jsx';

const card = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  minWidth: '180px',
});

const Stat = ({ label, value, sub }) => (
  <Box xcss={card}>
    <Stack space="space.050">
      <Text size="small">{label}</Text>
      <Heading size="large">{value}</Heading>
      {sub && <Text size="small">{sub}</Text>}
    </Stack>
  </Box>
);

const IssueLink = ({ k, label }) => <Link href={`/browse/${k}`}>{label || k}</Link>;

const GapsTable = ({ gaps }) => (
  <DynamicTable
    head={{ cells: [
      { key: 'sev', content: 'Severity' },
      { key: 'item', content: 'Item' },
      { key: 'gap', content: 'Gap' },
      { key: 'detail', content: 'Detail' },
      { key: 'ref', content: 'Guidance' },
    ] }}
    rows={[...gaps].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true })).map((g) => ({
      key: `${g.type}-${g.issueKey}`,
      cells: [
        { key: 'sev', content: <Lozenge appearance={SEVERITY_LOZENGE[g.severity]} isBold>{g.severity}</Lozenge> },
        { key: 'item', content: <IssueLink k={g.issueKey} label={`${g.docId} (${g.issueKey})`} /> },
        { key: 'gap', content: g.title },
        { key: 'detail', content: g.message },
        { key: 'ref', content: g.clause },
      ],
    }))}
    emptyView="No gaps found."
  />
);

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 };

const ClassTable = ({ byClass }) => {
  const order = ['C', 'B', 'A', 'Unclassified'].filter((c) => byClass[c]);
  return (
    <DynamicTable
      head={{ cells: [
        { key: 'cls', content: 'Safety class' },
        { key: 'req', content: 'Requirements' },
        { key: 'ver', content: 'Verified' },
        { key: 'cov', content: 'Coverage' },
        { key: 'open', content: 'Untested / failing' },
      ] }}
      rows={order.map((c) => {
        const x = byClass[c];
        const pct = x.total ? Math.round((x.verified / x.total) * 100) : 0;
        return {
          key: c,
          cells: [
            { key: 'cls', content: <Strong>{c === 'Unclassified' ? c : `Class ${c}`}</Strong> },
            { key: 'req', content: String(x.total) },
            { key: 'ver', content: String(x.verified) },
            { key: 'cov', content: <Lozenge appearance={pct === 100 ? 'success' : c === 'C' ? 'removed' : 'moved'}>{`${pct}%`}</Lozenge> },
            { key: 'open', content: `${x.untested} / ${x.failing}` },
          ],
        };
      })}
    />
  );
};

const Suggestions = ({ suggestions }) => (
  <SectionMessage appearance="discovery" title="Possible missing links">
    <Stack space="space.100">
      {suggestions.map((x) => (
        <Text key={x.testKey}>
          <IssueLink k={x.testKey} label={`${x.testDocId} (${x.testKey})`} /> has no requirement but its wording matches{' '}
          <IssueLink k={x.reqKey} label={`${x.reqDocId} (${x.reqKey})`} />{x.reqUntested ? ', which has no test' : ''} (shared terms: {x.sharedTerms.join(', ')}). Confirm before linking.
        </Text>
      ))}
    </Stack>
  </SectionMessage>
);

const RequirementsTable = ({ requirements }) => (
  <DynamicTable
    head={{ cells: [
      { key: 'req', content: 'Requirement' },
      { key: 'cls', content: 'Class' },
      { key: 'design', content: 'Design' },
      { key: 'tests', content: 'Verification tests' },
      { key: 'state', content: 'Status' },
    ] }}
    rows={requirements.map((r) => ({
      key: r.key,
      cells: [
        { key: 'req', content: <IssueLink k={r.key} label={`${r.key} ${r.summary}`} /> },
        { key: 'cls', content: r.safetyClass ? `Class ${r.safetyClass}` : '-' },
        { key: 'design', content: r.designs.length ? <Stack>{r.designs.map((d) => <Link key={d.url} href={d.url} openNewTab>{d.title}</Link>)}</Stack> : <Lozenge appearance="moved">None</Lozenge> },
        { key: 'tests', content: r.tests.length ? <Stack>{r.tests.map((t) => (
          <Inline key={t.key} space="space.050" alignBlock="center"><Lozenge appearance={RESULT[t.result].appearance}>{RESULT[t.result].label}</Lozenge><IssueLink k={t.key} label={t.docId} />{t.resultSource && <Text size="small">({t.resultSource})</Text>}</Inline>
        ))}</Stack> : <Text>None</Text> },
        { key: 'state', content: <Lozenge appearance={STATE[r.state].appearance} isBold>{STATE[r.state].label}</Lozenge> },
      ],
    }))}
  />
);

// ---------- Settings: which labels mean what in this project ----------

// [setting key, field label, help text]. Keys match src/settings.js.
const SETTING_FIELDS = [
  ['requirement', 'Requirement label', 'Jira label of a software requirement.'],
  ['test', 'Test label', 'Jira label of a verification test.'],
  ['classA', 'Safety class A label', 'Jira label for IEC 62304 class A.'],
  ['classB', 'Safety class B label', 'Jira label for IEC 62304 class B.'],
  ['classC', 'Safety class C label', 'Jira label for IEC 62304 class C.'],
  ['pass', 'Pass result label', 'Label for a passed test, on the Jira test or its Confluence test record.'],
  ['fail', 'Fail result label', 'Label for a failed test, on the Jira test or its Confluence test record.'],
  ['testRecord', 'Test record label', 'Confluence label of a test record page.'],
];

/**
 * Collapsed "Settings" section. Shows the project's label mapping; project
 * administrators can change and save it. Saving clears the cached result, and
 * onSaved reloads the dashboard so it re-checks with the new labels.
 */
const SettingsSection = ({ onSaved }) => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null); // response of the getSettings resolver
  const [form, setForm] = useState({}); // field key -> comma separated labels
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null); // { appearance, text }

  const show = async () => {
    setOpen(true);
    if (view?.ok) return;
    try {
      const res = await invoke('getSettings');
      setView(res);
      if (res.ok) setForm(res.settings);
    } catch (e) {
      setView({ ok: false, error: e.message });
    }
  };

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await invoke('saveSettings', { settings: form });
      if (!res.ok) {
        setNotice({ appearance: 'error', text: res.error });
        return;
      }
      setView(res);
      setForm(res.settings);
      setNotice({ appearance: 'success', text: 'Settings saved. Trace is re-checking the project with these labels.' });
      onSaved();
    } catch (e) {
      setNotice({ appearance: 'error', text: e.message });
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Heading size="medium">Settings</Heading>
        <Button appearance="subtle" onClick={show}>Show label settings</Button>
      </Inline>
    );
  }

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Heading size="medium">Settings</Heading>
        <Button appearance="subtle" onClick={() => setOpen(false)}>Hide</Button>
      </Inline>
      {!view && <Spinner label="Loading settings" />}
      {view && !view.ok && <SectionMessage appearance="error" title="Settings could not load"><Text>{view.error}</Text></SectionMessage>}
      {view?.ok && (
        <Stack space="space.150">
          <Text>
            The labels Trace uses to find requirements, tests, safety classes and results in this project. Separate
            several labels with commas. An empty field uses the default.
          </Text>
          {!view.canEdit && (
            <SectionMessage appearance="information">
              <Text>Only administrators of this project can change these settings.</Text>
            </SectionMessage>
          )}
          {SETTING_FIELDS.map(([key, label, help]) => (
            <Stack key={key} space="space.050">
              <Label labelFor={`trace-setting-${key}`}>{label}</Label>
              <Textfield
                id={`trace-setting-${key}`}
                value={form[key] ?? ''}
                placeholder={view.defaults[key]}
                isDisabled={!view.canEdit || saving}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              />
              <HelperMessage>{`${help} Default: ${view.defaults[key]}.`}</HelperMessage>
            </Stack>
          ))}
          {notice && <SectionMessage appearance={notice.appearance}><Text>{notice.text}</Text></SectionMessage>}
          {view.canEdit && (
            <Inline space="space.100">
              <LoadingButton appearance="primary" isLoading={saving} onClick={save}>Save</LoadingButton>
              <Button isDisabled={saving} onClick={() => setForm(view.defaults)}>Use defaults</Button>
            </Inline>
          )}
        </Stack>
      )}
    </Stack>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const [building, setBuilding] = useState(false);
  const [matrix, setMatrix] = useState(null);

  const load = (refresh = false) => {
    setData(null);
    invoke('getProjectStatus', { refresh }).then(setData).catch((e) => setData({ ok: false, error: e.message }));
  };
  useEffect(() => load(false), []);

  // After settings are saved: fetch the new result but keep showing the old
  // one until it arrives, so the Settings section (and its notice) stays open.
  const reloadAfterSettings = () => {
    invoke('getProjectStatus', { refresh: false }).then(setData).catch((e) => setData({ ok: false, error: e.message }));
  };

  const build = async () => {
    setBuilding(true);
    try {
      const res = await invoke('buildMatrix');
      if (res.ok) { setData(res); setMatrix(res.matrix); } else setMatrix({ error: res.error });
    } catch (e) {
      setMatrix({ error: e.message });
    } finally {
      setBuilding(false);
    }
  };

  // The report part of the page: loading, error, empty project or results.
  // It is a plain function, not a component, and the Settings section is
  // rendered once outside it, so saving settings (which reloads the report)
  // never remounts the Settings section or loses its notice.
  const body = () => {
    if (!data) return <Spinner size="large" label="Checking traceability" />;
    if (!data.ok) return <SectionMessage appearance="error" title="Trace could not load"><Text>{data.error}</Text></SectionMessage>;

    const { summary: s, gaps, requirements } = data.analysis;
    const suggestions = data.analysis.suggestions || [];
    const orphanTests = data.analysis.tests.filter((t) => t.verifies.length === 0);

    if (requirements.length === 0) {
      return (
        <Stack space="space.200">
          <EmptyState
            header={`No requirements found in ${data.projectKey}`}
            description='Trace checks work items labelled "req" (software requirements) and "test" (verification tests), or the labels set under Settings below. Add those labels, link each test to the requirement it verifies, and link design pages from Confluence. Then re-check.'
            primaryAction={<Button appearance="primary" onClick={() => load(true)}>Re-check now</Button>}
          />
        </Stack>
      );
    }

    return (
      <Stack space="space.300">
        <Inline spread="space-between" alignBlock="center" shouldWrap>
          <Stack space="space.050">
            <Heading size="large">Trace: audit readiness for {data.projectKey}</Heading>
            <LastChecked checkedAt={data.checkedAt} trigger={data.trigger} />
          </Stack>
          <Inline space="space.100">
            <Button onClick={() => load(true)}>Re-check now</Button>
            <LoadingButton appearance="primary" isLoading={building} onClick={build}>Build matrix</LoadingButton>
          </Inline>
        </Inline>

        {matrix && (matrix.error
          ? <SectionMessage appearance="error" title="Matrix not built"><Text>{matrix.error}</Text></SectionMessage>
          : <SectionMessage appearance="success" title={`Matrix ${matrix.created ? 'created' : 'updated'}`}><Link href={matrix.url} openNewTab>{matrix.title}</Link></SectionMessage>)}

        <SectionMessage appearance={s.auditReady ? 'success' : 'warning'} title={s.auditReady ? 'Audit-ready' : 'Not audit-ready'}>
          <Text>{s.headline}</Text>
        </SectionMessage>

        <Inline space="space.200" shouldWrap>
          <Stat label="Readiness score" value={`${s.readinessScore}/100`} sub="100 minus 12 per high, 6 per medium, 2 per low gap" />
          <Stat label="Verified requirements" value={`${s.verifiedRequirements} of ${s.requirements}`} sub={`${s.untestedRequirements} untested, ${s.failingRequirements} failing`} />
          <Stat label="Open gaps" value={String(s.gaps)} sub={`${s.high} high, ${s.medium} medium, ${s.low} low`} />
        </Inline>

        <Stack space="space.100">
          <Inline spread="space-between"><Strong>Verification coverage</Strong><Text>{s.coveragePercent}%</Text></Inline>
          <ProgressBar value={s.coveragePercent / 100} appearance={s.auditReady ? 'success' : 'default'} ariaLabel="Verification coverage" />
        </Stack>

        <Heading size="medium">Gaps (most severe first)</Heading>
        {suggestions.length > 0 && <Suggestions suggestions={suggestions} />}
        <GapsTable gaps={gaps} />

        <Heading size="medium">Coverage by safety class</Heading>
        <ClassTable byClass={s.byClass || {}} />

        <Heading size="medium">Requirements</Heading>
        <RequirementsTable requirements={requirements} />

        {orphanTests.length > 0 && (
          <Stack space="space.100">
            <Heading size="small">Tests without a requirement</Heading>
            {orphanTests.map((t) => <IssueLink key={t.key} k={t.key} label={`${t.key} ${t.summary}`} />)}
          </Stack>
        )}
      </Stack>
    );
  };

  return (
    <Stack space="space.300">
      {body()}
      <SettingsSection onSaved={reloadAfterSettings} />
      {data?.ok && <Disclaimer text={data.disclaimer} />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
