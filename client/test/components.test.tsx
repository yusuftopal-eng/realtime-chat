import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Composer } from '../src/components/Composer.tsx';
import { MessageList } from '../src/components/MessageList.tsx';
import { linkify } from '../src/lib/format.ts';

const me = { id: 'me', name: 'Yusuf', color: '#333' };
const other = { id: 'o', name: 'Ayşe', color: '#c00' };

describe('Composer', () => {
  it('sends on Enter, adds a line on Shift+Enter, and signals typing once per burst', async () => {
    const onSend = vi.fn();
    const onTyping = vi.fn();
    render(<Composer room="genel" onSend={onSend} onTyping={onTyping} />);
    const box = screen.getByLabelText('Mesaj');
    await userEvent.type(box, 'Merhaba');
    expect(onTyping).toHaveBeenCalledTimes(1);
    expect(onTyping).toHaveBeenCalledWith(true);
    await userEvent.type(box, '{Shift>}{Enter}{/Shift}dünya');
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.type(box, '{Enter}');
    expect(onSend).toHaveBeenCalledWith('Merhaba\ndünya');
    expect(box).toHaveValue('');
  });

  it('does not send whitespace', async () => {
    const onSend = vi.fn();
    render(<Composer room="genel" onSend={onSend} onTyping={() => {}} />);
    await userEvent.type(screen.getByLabelText('Mesaj'), '   {Enter}');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Gönder' })).toBeDisabled();
  });
});

describe('MessageList', () => {
  const base = {
    me,
    hasMore: false,
    loadingOlder: false,
    onLoadOlder: () => {},
    onRetry: () => {},
    onDiscard: () => {},
  };

  it('renders text safely and only http(s) links as anchors', () => {
    const now = Date.now();
    render(
      <MessageList
        {...base}
        pending={[]}
        messages={[
          {
            id: 1,
            room: 'genel',
            user: other,
            createdAt: now,
            text: '<img src=x onerror=alert(1)> bak: https://example.com/a?b=1.',
          },
          { id: 2, room: 'genel', user: other, createdAt: now + 1000, text: 'javascript:alert(1)' },
        ]}
      />,
    );
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://example.com/a?b=1');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    expect(screen.getAllByText('Ayşe')).toHaveLength(1); // second message grouped under the first
  });

  it('shows failed messages with retry and discard', () => {
    const onRetry = vi.fn();
    render(
      <MessageList
        {...base}
        onRetry={onRetry}
        messages={[]}
        pending={[{ clientId: 'c', text: 'selam', createdAt: 0, status: 'failed', error: 'Çok hızlı' }]}
      />,
    );
    expect(screen.getByText(/Çok hızlı/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Tekrar dene'));
    expect(onRetry).toHaveBeenCalledWith('c');
  });
});

it('linkify keeps surrounding punctuation out of links', () => {
  expect(linkify('(https://a.com/x), son')).toEqual([
    { kind: 'text', value: '(' },
    { kind: 'link', value: 'https://a.com/x' },
    { kind: 'text', value: '), son' },
  ]);
});
