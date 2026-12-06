// Demo data for the INSULIN-PUMP (IPMP) project.
//
// Demo story: "3 requirements have no verification evidence".
//   SRS-003, SRS-008, SRS-009 have no verification test -> REQ_NO_TEST (x3)
//   VT-004 last result FAILED (verifies SRS-004)         -> TEST_FAILED
//   VT-010 verifies no requirement (orphan test)         -> TEST_NO_REQ
//     VT-010 is in fact the auto-suspend test: Trace suggests linking it to
//     SRS-009, which is the fix shown in the demo video.
//   SRS-012 has a test but no design document            -> REQ_NO_DESIGN
// The seed removes seeded links that are no longer listed here, so changing
// "verifies" updates the site in place (issue keys stay stable).
//
// SRS-011 links its design doc through a URL in the description (not a
// remote link) to exercise the second design-link path.

export const PROJECT = { key: 'IPMP', name: 'INSULIN-PUMP' };
export const SPACE = { key: 'IPMP', name: 'Insulin Pump Design (IEC 62304)' };

export const DESIGN_PAGES = [
  {
    id: 'SDS-01',
    title: 'SDS-01 Insulin Delivery Control',
    body: `<p><strong>Software Design Specification</strong> for the delivery control software item (safety class C).</p>
<h2>Scope</h2><p>Basal and bolus delivery, motor step control, auto-suspend.</p>
<h2>Design</h2><ul><li>Delivery scheduler runs every 3 minutes and converts the active basal segment into motor steps (1 step = 0.025 U).</li>
<li>Bolus requests are queued and delivered at 1.5 U/min, interleaved with basal.</li>
<li>A watchdog cross-checks commanded versus encoder-measured steps.</li></ul>
<h2>Implements</h2><p>SRS-001, SRS-002, SRS-009</p>`,
  },
  {
    id: 'SDS-02',
    title: 'SDS-02 Alarms and Alerts',
    body: `<p><strong>Software Design Specification</strong> for the alarm manager (safety class C).</p>
<h2>Design</h2><ul><li>Alarm priorities follow IEC 60601-1-8 (high, medium, low).</li>
<li>Occlusion is inferred from motor current and missed encoder steps.</li>
<li>Unacknowledged high-priority alarms escalate after 5 minutes.</li></ul>
<h2>Implements</h2><p>SRS-004, SRS-005, SRS-006, SRS-010</p>`,
  },
  {
    id: 'SDS-03',
    title: 'SDS-03 Dose Calculation',
    body: `<p><strong>Software Design Specification</strong> for the bolus calculator (safety class C).</p>
<h2>Design</h2><ul><li>Suggested bolus = carbs / ICR + (BG - target) / ISF - IOB, floored at 0.</li>
<li>IOB uses a 4-hour curvilinear activity model.</li>
<li>All results are clamped by the configured maximum bolus.</li></ul>
<h2>Implements</h2><p>SRS-003, SRS-007, SRS-008</p>`,
  },
  {
    id: 'SDS-04',
    title: 'SDS-04 Data Logging and Communication',
    body: `<p><strong>Software Design Specification</strong> for event logging and wireless communication (safety class B).</p>
<h2>Design</h2><ul><li>Events are appended to a hash-chained ring buffer sized for 90 days.</li>
<li>Log export over USB uses a signed manifest.</li></ul>
<h2>Implements</h2><p>SRS-011</p>`,
  },
];

// design: which SDS page the requirement links to. null = deliberate gap.
// designVia: 'remote' (Jira remote link) or 'description' (URL in the text).
export const REQUIREMENTS = [
  { id: 'SRS-001', title: 'Basal delivery accuracy', cls: 'C', design: 'SDS-01', designVia: 'remote',
    text: 'The pump software shall deliver the programmed basal rate (0.05 to 15 U/h) with an accuracy of +/-5% measured over any 1-hour window.' },
  { id: 'SRS-002', title: 'Bolus delivery increments', cls: 'C', design: 'SDS-01', designVia: 'remote',
    text: 'The pump software shall deliver a requested bolus between 0.05 U and 25 U in increments of 0.05 U.' },
  { id: 'SRS-003', title: 'Maximum bolus limit', cls: 'C', design: 'SDS-03', designVia: 'remote',
    text: 'The pump software shall reject any bolus request above the user-configured maximum bolus and display the reason.' },
  { id: 'SRS-004', title: 'Occlusion detection', cls: 'C', design: 'SDS-02', designVia: 'remote',
    text: 'The pump software shall detect a delivery occlusion before 3 U of insulin has been missed and raise a high-priority alarm.' },
  { id: 'SRS-005', title: 'Low reservoir alert', cls: 'B', design: 'SDS-02', designVia: 'remote',
    text: 'The pump software shall raise a medium-priority alert when the reservoir holds 20 U or less.' },
  { id: 'SRS-006', title: 'Low battery alarm', cls: 'B', design: 'SDS-02', designVia: 'remote',
    text: 'The pump software shall raise an alarm when remaining battery capacity falls below 4 hours of typical operation.' },
  { id: 'SRS-007', title: 'Bolus calculator', cls: 'C', design: 'SDS-03', designVia: 'remote',
    text: 'The pump software shall suggest a bolus from carbohydrate intake, insulin-to-carb ratio, insulin sensitivity factor, target glucose and insulin on board.' },
  { id: 'SRS-008', title: 'Insulin on board tracking', cls: 'C', design: 'SDS-03', designVia: 'remote',
    text: 'The pump software shall track insulin on board using a 4-hour activity curve and subtract it from bolus suggestions.' },
  { id: 'SRS-009', title: 'Auto-suspend on predicted low glucose', cls: 'C', design: 'SDS-01', designVia: 'remote',
    text: 'The pump software shall suspend basal delivery when CGM data predicts glucose below 70 mg/dL within 30 minutes, and resume when the prediction recovers.' },
  { id: 'SRS-010', title: 'Alarm escalation', cls: 'C', design: 'SDS-02', designVia: 'remote',
    text: 'The pump software shall escalate an unacknowledged high-priority alarm to maximum volume plus vibration after 5 minutes.' },
  { id: 'SRS-011', title: 'Tamper-evident event log', cls: 'B', design: 'SDS-04', designVia: 'description',
    text: 'The pump software shall record 90 days of delivery and alarm events in a tamper-evident log.' },
  { id: 'SRS-012', title: 'Authenticated BLE pairing', cls: 'B', design: null, designVia: null,
    text: 'The pump software shall pair with CGM and phone apps only over authenticated, encrypted Bluetooth Low Energy (LE Secure Connections).' },
];

// verifies: requirement ids this test verifies. result: 'pass' | 'fail'.
// source: where the result is recorded. 'record' = a Confluence test record
// page (labels test-record + result-x) linked from the test; 'field' = the
// Jira "Test result" select field (falls back to a result-x label if the
// field cannot be created on the site).
export const TESTS = [
  { id: 'VT-001', title: 'Basal accuracy over 24 h gravimetric run', verifies: ['SRS-001'], result: 'pass', source: 'field',
    text: 'Gravimetric measurement of delivered basal at 0.05, 1.0 and 15 U/h over 24 hours.' },
  { id: 'VT-002', title: 'Bolus increment test', verifies: ['SRS-002'], result: 'pass', source: 'field',
    text: 'Request boluses from 0.05 U to 25 U in 0.05 U steps and confirm delivered volume.' },
  { id: 'VT-003', title: 'Bolus calculator table test', verifies: ['SRS-007'], result: 'pass', source: 'field',
    text: 'Table-driven test of 240 calculator cases with insulin on board fixed at zero.' },
  { id: 'VT-004', title: 'Occlusion detection bench test', verifies: ['SRS-004'], result: 'fail', source: 'record',
    text: 'Clamp the infusion line at basal 1 U/h and measure missed insulin at alarm. Last run: alarm at 4.1 U missed (limit 3 U).' },
  { id: 'VT-005', title: 'Low reservoir alert test', verifies: ['SRS-005'], result: 'pass', source: 'field',
    text: 'Drain reservoir to 21, 20 and 19 U and confirm alert at 20 U.' },
  { id: 'VT-006', title: 'Low battery alarm test', verifies: ['SRS-006'], result: 'pass', source: 'field',
    text: 'Simulated battery discharge curve; confirm alarm at 4 h remaining.' },
  { id: 'VT-007', title: 'Alarm escalation timing test', verifies: ['SRS-010'], result: 'pass', source: 'record',
    text: 'Raise a high-priority alarm, leave unacknowledged, confirm escalation at 5:00 +/- 5 s.' },
  { id: 'VT-008', title: 'Event log retention and tamper test', verifies: ['SRS-011'], result: 'pass', source: 'field',
    text: 'Fill log with 90 days of events; modify one record and confirm chain verification fails.' },
  { id: 'VT-009', title: 'BLE pairing security test', verifies: ['SRS-012'], result: 'pass', source: 'field',
    text: 'Attempt legacy pairing and unauthenticated connection; confirm both are refused.' },
  { id: 'VT-010', title: 'Predicted low glucose auto-suspend test', verifies: [], result: 'pass', source: 'record',
    text: 'CGM simulator replays a falling glucose trace. Confirm basal delivery is suspended when glucose is predicted below 70 mg/dL within 30 minutes, and resumes when the prediction recovers.' },
];
