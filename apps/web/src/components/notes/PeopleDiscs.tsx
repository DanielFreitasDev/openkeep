import type { Collaborator } from '@openkeep/shared';
import { useTranslation } from 'react-i18next';
import personDiscSvg from '../../assets/icons/person-disc.svg?raw';
import { isInvited } from '../../lib/drafts.js';
import { Icon } from '../Icon.js';
import { fitOnCard } from './ChipRow.js';

const discClass =
  'mt-[6px] mr-1 flex flex-none items-center justify-center rounded-full border-2 border-white bg-primary font-medium text-on-primary shadow-[0_1px_1px_1px_rgba(0,0,0,0.1)]';

type Person = Pick<Collaborator, 'userId' | 'name' | 'email'>;

/**
 * What a disc shows: an initial, or a silhouette for someone a draft will be
 * shared with (whether they have an account here is not known before that).
 */
function Face({ userId, name, email }: Person) {
  if (isInvited(userId)) return <Icon svg={personDiscSvg} size={26} />;
  return (name || email).charAt(0).toUpperCase();
}

/**
 * Everyone else on a shared note, at the end of its chip row (MATRIX CARD-16):
 * a disc each, 24px on a card and 30px in the open note and the composer, in a
 * 2px white rim, 4px apart, with "name (email)" in its tooltip. A click opens
 * the collaborators, as on Keep; the toolbar has the same way in for the
 * keyboard, so the discs stay out of the Tab order.
 */
export function PeopleDiscs({
  people,
  onCard = false,
  onOpen,
}: {
  people: Person[];
  onCard?: boolean;
  /** Opens the collaborators; without it (offline, in the Trash) a disc is only a picture. */
  onOpen?: () => void;
}) {
  const { t } = useTranslation('sharing');
  const { shown, more } = fitOnCard(people, onCard);
  const box = onCard ? 'h-6 w-6 text-[0.625rem]' : 'h-[30px] w-[30px] text-[0.8125rem]';
  return (
    <>
      {shown.map(({ userId, name, email }) => {
        const who = name && name !== email ? `${name} (${email})` : email;
        const label = t('sharedWithPerson', { who });
        return onOpen ? (
          <button
            key={userId}
            type="button"
            tabIndex={-1}
            aria-label={label}
            data-tooltip={who}
            className={`cursor-pointer ${discClass} ${box}`}
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
          >
            <Face userId={userId} name={name} email={email} />
          </button>
        ) : (
          <span
            key={userId}
            role="img"
            aria-label={label}
            data-tooltip={who}
            className={`${discClass} ${box}`}
          >
            <Face userId={userId} name={name} email={email} />
          </span>
        );
      })}
      {more > 0 && (
        <span className="mt-[6px] mr-[6px] h-6 w-6 flex-none cursor-default rounded-full bg-(--k-people-more-bg) text-center font-sans text-(--k-people-more-text) text-[11px] leading-6 shadow-[inset_0_0_0_1px_var(--k-people-more-outline)]">
          +{more}
        </span>
      )}
    </>
  );
}
