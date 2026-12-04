import type { User } from '@chat/shared';

export function Avatar({ user, size = 34 }: { user: User; size?: number }) {
  const initials = user.name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toLocaleUpperCase('tr-TR');
  return (
    <span
      className="avatar"
      style={{ background: user.color, width: size, height: size, fontSize: size * 0.4 }}
      aria-hidden>
      {initials}
    </span>
  );
}
