// Trace issue context panel (UI Kit). Shows the IEC 62304 trace status of the
// current Jira issue: linked tests and design docs for a requirement, linked
// requirements for a test, and any gaps. Reads the cached project check and
// works without Rovo.

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Text, Strong, Lozenge, SectionMessage, Link, Spinner, Heading, Button, Box,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { STATE, RESULT, SEVERITY_MESSAGE, LastChecked, Disclaimer } from './common.jsx';

const IssueRef = ({ issueKey, titles }) => (
  <Link href={`/browse/${issueKey}`}>{titles?.[issueKey] ? `${issueKey} ${titles[issueKey]}` : issueKey}</Link>
);

const Gaps = ({ gaps }) =>
  gaps.length === 0 ? (
    <SectionMessage appearance="success" title="No traceability gaps">
      <Text>This item is fully traced.</Text>
    </SectionMessage>
  ) : (
    <Stack space="space.100">
      {gaps.map((g) => (
        <SectionMessage key={`${g.type}-${g.issueKey}`} appearance={SEVERITY_MESSAGE[g.severity]} title={g.title}>
          <Text>{g.message}</Text>
          <Text size="small">Guidance: {g.clause}</Text>
        </SectionMessage>
      ))}
    </Stack>
  );

// "VT-010 looks like it verifies this requirement" (wording match, unconfirmed).
const Suggestions = ({ data }) =>
  (data.suggestions || []).length === 0 ? null : (
    <SectionMessage appearance="discovery" title="Possible missing link">
      {data.suggestions.map((x) => {
        const other = x.reqKey === data.key ? x.testKey : x.reqKey;
        const otherId = x.reqKey === data.key ? x.testDocId : x.reqDocId;
        return (
          <Text key={`${x.testKey}-${x.reqKey}`}>
            {x.reqKey === data.key ? 'Test ' : 'Requirement '}
            <Link href={`/browse/${other}`}>{`${otherId} (${other})`}</Link>
            {' '}shares wording with this item ({x.sharedTerms.join(', ')}). If it verifies it, link them with "verifies".
          </Text>
        );
      })}
    </SectionMessage>
  );

const Requirement = ({ data }) => {
  const s = STATE[data.state] || STATE.pending;
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Strong>Requirement</Strong>
        <Lozenge appearance={s.appearance} isBold>{s.label}</Lozenge>
        {data.designs.length === 0 && <Lozenge appearance="moved">No design</Lozenge>}
        {data.safetyClass && <Lozenge>Class {data.safetyClass}</Lozenge>}
      </Inline>
      <Heading size="xsmall">Verification tests</Heading>
      {data.tests.length === 0 ? <Text>None linked.</Text> : data.tests.map((t) => (
        <Inline key={t.key} space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={RESULT[t.result].appearance}>{RESULT[t.result].label}</Lozenge>
          <IssueRef issueKey={t.key} titles={data.titles} />
          {t.resultSource && <Text size="small">({t.resultSource})</Text>}
        </Inline>
      ))}
      <Heading size="xsmall">Design documents</Heading>
      {data.designs.length === 0 ? <Text>None linked.</Text> : data.designs.map((d) => (
        <Link key={d.url} href={d.url} openNewTab>{d.title}</Link>
      ))}
      <Gaps gaps={data.gaps} />
      <Suggestions data={data} />
    </Stack>
  );
};

const VerificationTest = ({ data }) => (
  <Stack space="space.150">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Strong>Verification test</Strong>
      <Lozenge appearance={RESULT[data.result].appearance} isBold>Last result: {RESULT[data.result].label}</Lozenge>
    </Inline>
    {data.resultSource && (
      <Text size="small">Source: {data.record ? <Link href={data.record.url} openNewTab>{data.record.title}</Link> : data.resultSource}</Text>
    )}
    <Heading size="xsmall">Verifies</Heading>
    {data.verifies.length === 0 ? <Text>No requirement.</Text> : data.verifies.map((k) => (
      <IssueRef key={k} issueKey={k} titles={data.titles} />
    ))}
    <Gaps gaps={data.gaps} />
    <Suggestions data={data} />
  </Stack>
);

const App = () => {
  const [data, setData] = useState(null);
  const load = (refresh = false) => {
    setData(null);
    invoke('getTrace', { refresh }).then(setData).catch((e) => setData({ ok: false, error: e.message }));
  };
  useEffect(() => load(false), []);

  if (!data) return <Spinner label="Checking traceability" />;
  if (!data.ok) return <SectionMessage appearance="error" title="Trace could not load"><Text>{data.error}</Text></SectionMessage>;

  return (
    <Stack space="space.200">
      {data.kind === 'requirement' && <Requirement data={data} />}
      {data.kind === 'test' && <VerificationTest data={data} />}
      {data.kind === 'other' && (
        <Text>This work item is not labelled as a requirement (<Strong>req</Strong>) or a verification test (<Strong>test</Strong>), so Trace does not check it.</Text>
      )}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <LastChecked checkedAt={data.checkedAt} trigger={data.trigger} />
        <Button appearance="subtle" spacing="compact" onClick={() => load(true)}>Re-check now</Button>
      </Inline>
      <Disclaimer text={data.disclaimer} />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
