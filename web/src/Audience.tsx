import type { FlagClient } from '@flags/sdk';
import type { Flag } from './api.ts';
import { type ShopUser, USERS } from './users.ts';

interface Props {
  client: FlagClient;
  flags: Flag[];
  flagKey: string | null;
  onFlag: (key: string) => void;
  viewer: ShopUser;
}

export function Audience({ client, flags, flagKey, onFlag, viewer }: Props) {
  const key = flagKey ?? flags[0]?.key;
  if (!key) return <p className="muted">Add a flag to see who gets it.</p>;

  const included = new Set(USERS.filter((user) => client.isEnabled(key, user)));

  return (
    <div>
      <label className="viewing">
        Flag
        <select value={key} onChange={(event) => onFlag(event.target.value)}>
          {flags.map((flag) => (
            <option key={flag.key} value={flag.key}>
              {flag.name}
            </option>
          ))}
        </select>
      </label>

      <p className="count">
        <b>{included.size}</b> of {USERS.length} sample users get this feature (
        {Math.round((included.size / USERS.length) * 100)}%)
      </p>

      <ul className="grid" aria-label="Sample users">
        {USERS.map((user) => {
          const on = included.has(user);
          return (
            <li
              key={user.id}
              className={[
                'dot',
                on ? 'on' : '',
                user.plan,
                user.id === viewer.id ? 'viewer' : '',
              ].join(' ')}
              title={`${user.id} · ${user.country} · ${user.plan} · ${on ? 'on' : 'off'}`}
            />
          );
        })}
      </ul>

      <ul className="legend">
        <li>
          <i className="dot on" /> gets the feature
        </li>
        <li>
          <i className="dot" /> does not
        </li>
        <li>
          <i className="dot pro" /> pro plan
        </li>
        <li>
          <i className="dot viewer" /> {viewer.name}
        </li>
      </ul>

      <p className="muted">
        Each user hashes to a fixed bucket per flag, so the share lands close to
        the rollout, not exactly on it. Raise the rollout and users are only
        ever added, never swapped.
      </p>
    </div>
  );
}
