import { useTranslation } from 'react-i18next';
import addSvg from '../../assets/icons/add.svg?raw';
import chevronLeftSvg from '../../assets/icons/chevron-left.svg?raw';
import chevronRightSvg from '../../assets/icons/chevron-right.svg?raw';
import deleteSvg from '../../assets/icons/delete-48.svg?raw';
import { Icon } from '../Icon.js';

const PLATE =
  'bg-white/96 dark:bg-[rgb(40_41_44/0.96)] shadow-[0_2px_2px_0_rgb(0_0_0/0.14),0_3px_1px_-2px_rgb(0_0_0/0.2),0_1px_5px_0_rgb(0_0_0/0.12)]';

function PagerButton({
  svg,
  label,
  round = false,
  onClick,
}: {
  svg: string;
  label: string;
  round?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={label}
      onClick={onClick}
      className={`group flex flex-none cursor-pointer items-center justify-center focus-visible:outline-2 focus-visible:outline-(--primary) ${
        round ? `h-[35px] w-[35px] rounded-full ${PLATE}` : 'h-10 w-10'
      }`}
    >
      <Icon
        svg={svg}
        size={round ? 18 : 24}
        className="text-(--k-glyph) opacity-[.54] group-hover:opacity-[.87]"
      />
    </button>
  );
}

/**
 * Keep's pager over the foot of the paper, for a note with more than one
 * drawing (MATRIX DRAW-08, measured at 1440×900): the bin, "Drawing 1/3"
 * between two arrows, and a new page. It gets out of the way of a stroke and
 * comes back a second after it.
 */
export function DrawingPager({
  page,
  total,
  away,
  onDelete,
  onPrevious,
  onNext,
  onNew,
}: {
  /** Which of the note's drawings is open, from 1. */
  page: number;
  total: number;
  away: boolean;
  onDelete: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onNew: () => void;
}) {
  const { t } = useTranslation('drawing');
  return (
    <div
      data-testid="drawing-pager"
      className={`pointer-events-none absolute inset-x-0 bottom-0 mb-2.5 flex h-15 items-center justify-center transition-[opacity,visibility] duration-[218ms] ease-linear *:pointer-events-auto ${
        away ? 'invisible opacity-0' : 'opacity-100'
      }`}
    >
      <PagerButton round svg={deleteSvg} label={t('deletePage')} onClick={onDelete} />
      <div className={`m-2.5 flex rounded-[2px] ${PLATE}`}>
        <PagerButton svg={chevronLeftSvg} label={t('previousPage')} onClick={onPrevious} />
        <div className="border-[#dadce0] border-x p-[13px] text-[12px] leading-[normal] [font-family:Roboto,Arial,sans-serif] dark:border-[#5f6368]">
          {t('pageOf', { page, total })}
        </div>
        <PagerButton svg={chevronRightSvg} label={t('nextPage')} onClick={onNext} />
      </div>
      <PagerButton round svg={addSvg} label={t('newPage')} onClick={onNew} />
    </div>
  );
}
