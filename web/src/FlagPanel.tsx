import type { Rule } from '@flags/sdk';
import { type FormEvent, useEffect, useState } from 'react';
import { api, type Change, type Flag, type FlagPatch } from './api.ts';
import { ATTRIBUTES } from './users.ts';

interface Props {
  flags: Flag[];
  adminKey: string;
  selected: string | null;
  onSelect: (key: string | null) => void;
  onSave: (key: string, patch: FlagPatch) => void;
  onCreate: (key: string, name: string) => void;
  onRemove: (key: string) => void;
}

function describeRule(rule: Rule): string {
  return `${rule.attribute} is ${rule.op === 'in' ? '' : 'not '}${rule.values.join(' or ')}`;
}

function summary(flag: Flag): string {
  if (!flag.enabled) return 'Off';
  const share = flag.rollout === 100 ? '' : `${flag.rollout}% of `;
  if (flag.rules.length === 0) return share ? `${share}users` : 'Everyone';
  const where = flag.rules.map(describeRule).join(' and ');
  return `${share ? share + 'users' : 'Users'} where ${where}`;
}

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

export function FlagPanel(props: Props) {
  const { flags, selected, onSelect } = props;
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Flags</h2>
        <span className="muted">{flags.length} in this sandbox</span>
      </header>
      <ul className="flags">
        {flags.map((flag) => (
          <li
            key={flag.key}
            className={flag.key === selected ? 'flag open' : 'flag'}
          >
            <div className="flag-row">
              <Switch
                on={flag.enabled}
                label={`${flag.name}: ${flag.enabled ? 'on' : 'off'}`}
                onChange={(enabled) => props.onSave(flag.key, { enabled })}
              />
              <button
                className="flag-title"
                aria-expanded={flag.key === selected}
                onClick={() =>
                  onSelect(flag.key === selected ? null : flag.key)
                }
              >
                <strong>{flag.name}</strong>
                <code>{flag.key}</code>
                <span className="muted">{summary(flag)}</span>
              </button>
            </div>
            {flag.key === selected && <Editor flag={flag} {...props} />}
          </li>
        ))}
      </ul>
      <NewFlag
        taken={flags.map((flag) => flag.key)}
        onCreate={props.onCreate}
      />
    </section>
  );
}

function Switch(props: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      className="switch"
      onClick={() => props.onChange(!props.on)}
    >
      <span />
    </button>
  );
}

function Editor({ flag, adminKey, onSave, onRemove }: Props & { flag: Flag }) {
  const [rollout, setRollout] = useState(flag.rollout);
  useEffect(() => setRollout(flag.rollout), [flag.rollout]);

  // saved on release, not on every step of the drag
  const commit = () => {
    if (rollout !== flag.rollout) onSave(flag.key, { rollout });
  };

  return (
    <div className="editor">
      {flag.description && <p className="muted">{flag.description}</p>}

      <label className="field">
        <span>
          Rollout <b>{rollout}%</b>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          value={rollout}
          onChange={(event) => setRollout(Number(event.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
      </label>

      <div className="field">
        <span>Only for users where</span>
        {flag.rules.length === 0 && (
          <p className="muted">No rules. All users qualify.</p>
        )}
        <ul className="rules">
          {flag.rules.map((rule, index) => (
            <li key={index}>
              {describeRule(rule)}
              <button
                className="link"
                aria-label={`Remove rule: ${describeRule(rule)}`}
                onClick={() =>
                  onSave(flag.key, {
                    rules: flag.rules.filter((_, i) => i !== index),
                  })
                }
              >
                remove
              </button>
            </li>
          ))}
        </ul>
        <RuleForm
          onAdd={(rule) => onSave(flag.key, { rules: [...flag.rules, rule] })}
        />
      </div>

      <History adminKey={adminKey} flag={flag} />

      <button className="link danger" onClick={() => onRemove(flag.key)}>
        Delete flag
      </button>
    </div>
  );
}

function RuleForm({ onAdd }: { onAdd: (rule: Rule) => void }) {
  const [attribute, setAttribute] = useState('plan');
  const [op, setOp] = useState<Rule['op']>('in');
  const [values, setValues] = useState<string[]>([]);

  const toggle = (value: string) =>
    setValues((list) =>
      list.includes(value) ? list.filter((v) => v !== value) : [...list, value],
    );

  return (
    <div className="rule-form">
      <select
        aria-label="Attribute"
        value={attribute}
        onChange={(event) => {
          setAttribute(event.target.value);
          setValues([]);
        }}
      >
        {Object.keys(ATTRIBUTES).map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <select
        aria-label="Condition"
        value={op}
        onChange={(event) => setOp(event.target.value as Rule['op'])}
      >
        <option value="in">is</option>
        <option value="not_in">is not</option>
      </select>
      <span className="chips">
        {ATTRIBUTES[attribute].map((value) => (
          <button
            key={value}
            className={values.includes(value) ? 'chip on' : 'chip'}
            aria-pressed={values.includes(value)}
            onClick={() => toggle(value)}
          >
            {value}
          </button>
        ))}
      </span>
      <button
        className="button small"
        disabled={values.length === 0}
        onClick={() => {
          onAdd({ attribute, op, values });
          setValues([]);
        }}
      >
        Add rule
      </button>
    </div>
  );
}

function describeChange({ action, before, after }: Change): string {
  if (action === 'created') return 'Created';
  if (action === 'deleted') return 'Deleted';
  if (!before || !after) return 'Updated';
  const parts: string[] = [];
  if (before.enabled !== after.enabled)
    parts.push(after.enabled ? 'Turned on' : 'Turned off');
  if (before.rollout !== after.rollout) {
    parts.push(`Rollout ${before.rollout}% to ${after.rollout}%`);
  }
  if (JSON.stringify(before.rules) !== JSON.stringify(after.rules)) {
    const rules = after.rules ?? [];
    parts.push(
      rules.length
        ? `Rules: ${rules.map(describeRule).join(', ')}`
        : 'Rules cleared',
    );
  }
  if (before.name !== after.name) parts.push(`Renamed to "${after.name}"`);
  if (before.description !== after.description)
    parts.push('Description edited');
  return parts.join(', ') || 'Saved without changes';
}

function History({ adminKey, flag }: { adminKey: string; flag: Flag }) {
  const [changes, setChanges] = useState<Change[]>([]);

  // version changes on every save, including ones made in another tab
  useEffect(() => {
    let stale = false;
    api
      .history(adminKey, flag.key)
      .then((list) => !stale && setChanges(list))
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [adminKey, flag.key, flag.version]);

  return (
    <div className="field">
      <span>History</span>
      <ol className="history">
        {changes.slice(0, 6).map((change) => (
          <li key={change.id}>
            <time dateTime={change.createdAt}>
              {new Date(change.createdAt).toLocaleTimeString()}
            </time>
            {describeChange(change)}
          </li>
        ))}
      </ol>
    </div>
  );
}

function NewFlag(props: {
  taken: string[];
  onCreate: (key: string, name: string) => void;
}) {
  const [name, setName] = useState('');
  const key = slug(name);
  const duplicate = props.taken.includes(key);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!key || duplicate) return;
    props.onCreate(key, name.trim());
    setName('');
  };

  return (
    <form className="new-flag" onSubmit={submit}>
      <input
        aria-label="New flag name"
        placeholder="New flag name"
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <button className="button" disabled={!key || duplicate}>
        Add flag
      </button>
      {name && (
        <span className="muted">
          {duplicate ? 'A flag with this key already exists: ' : 'Key: '}
          <code>{key || '?'}</code>
        </span>
      )}
    </form>
  );
}
