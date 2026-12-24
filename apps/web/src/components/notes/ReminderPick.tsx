import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import dropSvg from '../../assets/icons/arrow-drop-down-18.svg?raw';
import { formatClockTime } from '../../lib/dates.js';
import {
  freeTime,
  putAllDay,
  putDay,
  putTime,
  REPEAT_CHOICES,
  type ReminderForm,
  repeatChoiceName,
  repeatName,
  typeDay,
  typeTime,
} from '../../lib/reminder-form.js';
import { at, type DayTimes, formatDay, NIGHT } from '../../lib/reminder-time.js';
import { DayPicker } from './DayPicker.js';
import {
  Hanging,
  HangingField,
  OptionList,
  PickerHead,
  PickInput,
  pickerAnswerClass,
  pickerBoxClass,
  RoundButton,
} from './ReminderFields.js';

interface Opened {
  list: 'date' | 'time' | 'repeat';
  /** It takes the focus: the keys opened it, or it hangs from nothing that can hold it. */
  focused: boolean;
  /** When it was opened, which decides the times that are still to come. */
  now: Date;
}

/**
 * Keep's "Pick date & time" (MATRIX REM-05): a day and a time to be typed or
 * picked, and how it repeats. What cannot be saved is underlined in red and
 * puts "Save" out of reach.
 */
export function ReminderPick({
  form,
  times,
  onChange,
  onBack,
  onRepeat,
  onSave,
}: {
  form: ReminderForm;
  times: DayTimes;
  onChange: (change: (form: ReminderForm) => ReminderForm) => void;
  onBack: () => void;
  /** Opens the view of a custom repeat. */
  onRepeat: () => void;
  onSave: () => void;
}) {
  const { t, i18n } = useTranslation('reminders');
  const lang = i18n.language;
  const repeatId = useId();
  const [opened, setOpened] = useState<Opened | null>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const timeButtonRef = useRef<HTMLButtonElement>(null);
  const repeatButtonRef = useRef<HTMLButtonElement>(null);
  const open = (list: Opened['list'], focused: boolean) =>
    setOpened({ list, focused, now: new Date() });
  const close = (list: Opened['list']) => setOpened((o) => (o?.list === list ? null : o));
  const blocked = form.wrongDay || form.wrongTime;

  const clock = (time: string) => formatClockTime(at(form.day, time).toISOString(), lang);
  const slots = [
    { key: 'slotMorning', time: times.morning },
    { key: 'slotAfternoon', time: times.afternoon },
    { key: 'slotEvening', time: times.evening },
    { key: 'slotNight', time: NIGHT },
  ] as const;

  const chooseTime = (change: (f: ReminderForm) => ReminderForm, focusOn: HTMLElement | null) => {
    onChange(change);
    focusOn?.focus();
    close('time');
  };

  return (
    <div data-reminder-box="" className={`${pickerBoxClass} w-[300px]`}>
      <PickerHead title={t('pickDateTime')} onBack={onBack} />
      <div className="box-content w-[250px] px-[15px] pb-[15px] max-md:box-border max-md:w-full">
        <HangingField className="mt-[15px]" onLeave={() => close('date')}>
          <PickInput
            ref={dateRef}
            value={formatDay(form.day, lang)}
            label={t('addDate')}
            wrong={form.wrongDay}
            onMouseDown={() => open('date', false)}
            onArrowDown={() => open('date', true)}
            onCommit={(text) => onChange((f) => typeDay(f, text, new Date(), lang))}
            className="block w-full cursor-pointer"
          />
          <RoundButton
            svg={dropSvg}
            label={t('dateOptions')}
            aria-haspopup="dialog"
            aria-expanded={opened?.list === 'date'}
            onClick={(e) => {
              // A press of the pointer leaves the focus in the field, as on Keep.
              if (e.detail > 0) dateRef.current?.focus();
              open('date', e.detail === 0);
            }}
            className="absolute top-0 right-0"
          />
          {opened?.list === 'date' && (
            <Hanging>
              <DayPicker
                key={+form.day}
                value={form.day}
                label={t('addDate')}
                focused={opened.focused}
                onPick={(day) => {
                  onChange((f) => putDay(f, day, new Date()));
                  dateRef.current?.focus();
                  close('date');
                }}
              />
            </Hanging>
          )}
        </HangingField>

        <HangingField className="mt-[15px]" onLeave={() => close('time')}>
          <PickInput
            ref={timeRef}
            value={
              form.allDay
                ? t('slotAllDay')
                : (form.notATime ?? (form.time === null ? '' : clock(form.time)))
            }
            label={t('addTime')}
            wrong={form.wrongTime}
            readOnly={form.allDay}
            onMouseDown={() => open('time', false)}
            onArrowDown={() => open('time', true)}
            onEnter={() => {
              if (opened) timeButtonRef.current?.focus();
              close('time');
            }}
            onCommit={(text) => onChange((f) => typeTime(f, text, new Date(), lang))}
            className="block w-full cursor-pointer"
          />
          <RoundButton
            ref={timeButtonRef}
            svg={dropSvg}
            label={t('timeOptions')}
            aria-haspopup="menu"
            aria-expanded={opened?.list === 'time'}
            onClick={() => open('time', true)}
            className="absolute top-0 right-0"
          />
          {opened?.list === 'time' && (
            <Hanging className="w-full">
              <OptionList
                label={t('timeOptions')}
                focused={opened.focused}
                options={[
                  ...slots.map(({ key, time }) => ({
                    key,
                    label: t(key),
                    detail: clock(time),
                    off: at(form.day, time) <= opened.now,
                    onPick: () => chooseTime((f) => putTime(f, time, new Date()), timeRef.current),
                  })),
                  {
                    key: 'slotAllDay',
                    label: t('slotAllDay'),
                    onPick: () =>
                      chooseTime((f) => putAllDay(f, new Date()), timeButtonRef.current),
                  },
                  {
                    key: 'slotCustom',
                    label: t('slotCustom'),
                    onPick: () => {
                      chooseTime(freeTime, timeRef.current);
                      timeRef.current?.select();
                    },
                  },
                ]}
              />
            </Hanging>
          )}
        </HangingField>

        <HangingField className="mt-[15px]" onLeave={() => close('repeat')}>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: the button at its end is the control; the words only make it bigger for the pointer, as on Keep */}
          <div
            id={repeatId}
            onMouseDown={(e) => {
              e.preventDefault();
              open('repeat', true);
            }}
            className="cursor-pointer break-words border-(--k-field-rule) border-b py-[5px]"
          >
            {repeatName(form, t, lang)}
          </div>
          <RoundButton
            ref={repeatButtonRef}
            svg={dropSvg}
            label={t('repeatOptions')}
            aria-haspopup="menu"
            aria-expanded={opened?.list === 'repeat'}
            aria-describedby={repeatId}
            onClick={() => open('repeat', true)}
            className="absolute top-0 right-0"
          />
          {opened?.list === 'repeat' && (
            <Hanging className="w-full">
              <OptionList
                label={t('repeatOptions')}
                focused
                options={REPEAT_CHOICES.map((choice) => ({
                  key: choice,
                  label: repeatChoiceName(choice, t),
                  onPick: () => {
                    if (choice === 'custom') {
                      onRepeat();
                      return;
                    }
                    onChange((f) => ({ ...f, repeat: choice }));
                    repeatButtonRef.current?.focus();
                    close('repeat');
                  },
                }))}
              />
            </Hanging>
          )}
        </HangingField>
      </div>

      <div className="px-[5px] pt-[5px] pb-[13px] text-right">
        <button
          type="button"
          aria-disabled={blocked || undefined}
          onClick={() => !blocked && onSave()}
          className={pickerAnswerClass}
        >
          {t('common:save')}
        </button>
      </div>
    </div>
  );
}
