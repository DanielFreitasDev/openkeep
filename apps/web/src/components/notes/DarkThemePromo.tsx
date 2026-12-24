import { useTranslation } from 'react-i18next';
import { useUiStore } from '../../stores/ui.js';
import { blueWash, greyWash, textButtonFace } from '../text-button.js';

/**
 * Keep's dark-theme card at the head of the board, for an account that has
 * never turned the dark theme on: "Got it" dismisses it, "Turn it on" switches
 * the theme and dismisses it too. The geometry is Keep's (16px in on the
 * left and top, 12px on the right and bottom, 20px between the picture and
 * the words); the picture is OpenKeep's own — Keep's is Google's artwork.
 */
export function DarkThemePromo({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation('notes');
  const setTheme = useUiStore((s) => s.setTheme);
  // On this card the button with the focus has a hairline inside its edge too.
  const button = `${textButtonFace} h-9 flex-none px-6 -outline-offset-1 outline-(--k-focus-frame) focus-visible:outline-1`;
  return (
    <section
      aria-label={t('promoDarkTitle')}
      className="rounded-lg border border-(--k-promo-border) bg-(--k-promo-bg) pt-4 pr-3 pb-3 pl-4"
    >
      <div className="flex gap-5">
        <NightLampArt />
        <div className="mr-1 min-w-0 flex-1">
          <h2 className="font-display font-medium text-(--k-promo-title) text-base leading-6 tracking-[0.1px]">
            {t('promoDarkTitle')}
          </h2>
          <p className="font-sans text-(--k-promo-body) text-sm leading-5 tracking-[0.2px]">
            {t('promoDarkBody')}
          </p>
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-1">
        <button
          type="button"
          onClick={onDismiss}
          className={`${button} ${greyWash} text-(--k-promo-dismiss)`}
        >
          {t('promoGotIt')}
        </button>
        <button
          type="button"
          onClick={() => {
            setTheme('dark');
            onDismiss();
          }}
          className={`${button} ${blueWash} text-(--k-promo-action)`}
        >
          {t('promoTurnOn')}
        </button>
      </div>
    </section>
  );
}

/** A lamp lit in the dark: a 64px disc, OpenKeep's own drawing. */
function NightLampArt() {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" className="h-16 w-16 flex-none">
      <defs>
        <clipPath id="night-lamp-disc">
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath="url(#night-lamp-disc)">
        <rect width="64" height="64" fill="#202124" />
        <path d="M23 31h18l15 33H8z" fill="#fdd663" opacity="0.3" />
        <rect x="31" y="0" width="2" height="17" fill="#9aa0a6" />
        <path d="M25 17h14l6 14H19z" fill="#9aa0a6" />
        <circle cx="32" cy="33" r="4" fill="#fdd663" />
        <rect x="0" y="54" width="64" height="10" fill="#fbbc04" opacity="0.55" />
      </g>
    </svg>
  );
}
