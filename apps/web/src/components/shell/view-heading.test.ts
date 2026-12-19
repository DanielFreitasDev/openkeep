import { describe, expect, it } from 'vitest';
import { headerViewTitle, viewHeading } from './view-heading.js';

describe('viewHeading', () => {
  it('names each board after its menu entry', () => {
    expect(viewHeading('/')).toEqual({ key: 'navNotes' });
    expect(viewHeading('/reminders')).toEqual({ key: 'navReminders' });
    expect(viewHeading('/archive/')).toEqual({ key: 'navArchive' });
    expect(viewHeading('/trash')).toEqual({ key: 'navTrash' });
    expect(viewHeading('/templates')).toEqual({ key: 'navTemplates' });
    expect(viewHeading('/search')).toEqual({ key: 'searchPlaceholder' });
  });

  it('names a label page after the label, nested path included', () => {
    expect(viewHeading('/label/Work%2FClients')).toEqual({ label: 'Work/Clients' });
    expect(viewHeading('/label/Travel/Lisbon')).toEqual({ label: 'Travel/Lisbon' });
    expect(viewHeading('/label/50%')).toEqual({ label: '50%' });
  });

  it('has nothing to say about a route that renders no board', () => {
    expect(viewHeading('/share')).toBeNull();
  });
});

describe('headerViewTitle', () => {
  it("puts the page's name in the header where Keep does", () => {
    expect(headerViewTitle('/archive')).toEqual({ key: 'navArchive' });
    expect(headerViewTitle('/reminders')).toEqual({ key: 'navReminders' });
    expect(headerViewTitle('/trash/')).toEqual({ key: 'navTrash' });
    expect(headerViewTitle('/templates')).toEqual({ key: 'navTemplates' });
    expect(headerViewTitle('/label/okp-teste')).toEqual({ label: 'okp-teste' });
  });

  it('keeps the logo on Notes and on the search screen', () => {
    expect(headerViewTitle('/')).toBeNull();
    expect(headerViewTitle('/search')).toBeNull();
    expect(headerViewTitle('/share')).toBeNull();
  });
});
