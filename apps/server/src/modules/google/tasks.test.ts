import { describe, expect, it } from 'vitest';
import { taskDue, taskTitle } from './tasks.js';

describe('taskTitle', () => {
  it('joins title and text the way Keep does', () => {
    expect(taskTitle('OKP lembrete Tarefas', 'teste sintético de lembrete')).toBe(
      'OKP lembrete Tarefas - teste sintético de lembrete',
    );
  });

  it('uses either half alone, flattens lines and falls back when both are empty', () => {
    expect(taskTitle('', 'line one\nline two')).toBe('line one line two');
    expect(taskTitle(' Title ', '  ')).toBe('Title');
    expect(taskTitle('', '')).toBe('Reminder');
  });

  it('stays inside Google Tasks’ 1024-character title', () => {
    expect(taskTitle('t', 'x'.repeat(5000))).toHaveLength(1024);
  });
});

describe('taskDue', () => {
  it('is the reminder’s own calendar day, at midnight UTC as the Tasks API wants', () => {
    // 23:30 on 1 March in Fortaleza (UTC-3) is already 2 March in UTC.
    expect(taskDue(new Date('2027-03-02T02:30:00Z'), 'America/Fortaleza')).toBe(
      '2027-03-01T00:00:00.000Z',
    );
    expect(taskDue(new Date('2027-03-01T23:30:00Z'), 'Asia/Tokyo')).toBe(
      '2027-03-02T00:00:00.000Z',
    );
  });
});
