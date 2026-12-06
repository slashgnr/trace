// Trace project dashboard (UI Kit, jira:projectPage). Audit readiness for the
// whole project without Rovo: score, coverage, gaps and the matrix button.

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Box, Text, Strong, Heading, Lozenge, SectionMessage, ProgressBar, DynamicTable,
  Link, Spinner, Button, LoadingButton, EmptyState, xcss,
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

const App = () => {
  const [data, setData] = useState(null);
  const [building, setBuilding] = useState(false);
  const [matrix, setMatrix] = useState(null);

  const load = (refresh = false) => {
    setData(null);
    invoke('getProjectStatus', { refresh }).then(setData).catch((e) => setData({ ok: false, error: e.message }));
  };
  useEffect(() => load(false), []);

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
          description='Trace checks work items labelled "req" (software requirements) and "test" (verification tests). Add those labels, link each test to the requirement it verifies, and link design pages from Confluence. Then re-check.'
          primaryAction={<Button appearance="primary" onClick={() => load(true)}>Re-check now</Button>}
        />
        <Disclaimer text={data.disclaimer} />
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

      <Disclaimer text={data.disclaimer} />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
