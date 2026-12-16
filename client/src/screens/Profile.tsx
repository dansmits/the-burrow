import { useEffect, useRef, useState } from 'react';
import {
  api,
  type ActivityPerson,
  type FamilyPerson,
  type Person,
} from '../api.ts';
import { Masthead } from '../ui.tsx';
import { back } from '../navigation.ts';
import { familyLine, formatBirthday } from './Family.tsx';

type ProfileData = {
  person: FamilyPerson;
  people: FamilyPerson[];
  activity: ActivityPerson | null;
};

export function canSeeProfileActivity(
  viewer: Pick<Person, 'id' | 'role'>,
  personId: string,
): boolean {
  return viewer.id === personId || viewer.role === 'admin';
}

export function Profile({
  me,
  slug,
  go,
}: {
  me: Person;
  slug: string;
  go: (path: string) => void;
}) {
  const [data, setData] = useState<ProfileData | null>(null);
  const [missing, setMissing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    setData(null);
    setMissing(false);
    setNotice(null);

    api.people()
      .then(async (people) => {
        const person = people.find((candidate) => candidate.slug === slug);
        if (!person) {
          if (current) setMissing(true);
          return;
        }
        const activityResult = !canSeeProfileActivity(me, person.id)
          ? Promise.resolve(null)
          : me.role === 'admin'
            ? api.adminActivityOverview().then(
                (overview) =>
                  overview.people.find((row) => row.user_id === person.id) ?? null,
              )
            : api.myActivity();
        const activity = await activityResult;
        if (!current) return;
        setData({
          person,
          people,
          activity,
        });
      })
      .catch((error: unknown) => {
        if (current) {
          setNotice(error instanceof Error ? error.message : 'that family card did not open');
        }
      });

    return () => {
      current = false;
    };
  }, [me.id, me.role, slug]);

  useEffect(() => {
    if (data || missing) headingRef.current?.focus();
  }, [data, missing]);

  if (missing) {
    return (
      <main className="touch fc-profile">
        <h1 className="pvisually-hidden" ref={headingRef} tabIndex={-1}>Family profile not found</h1>
        <Masthead title="Family Cards" />
        <div className="fc-ground-actions">
          <button className="fc-back" type="button" onClick={() => back('/family', go)}>← back to the family</button>
        </div>
        <p className="fc-ground-note">Nobody by that name lives in The Burrow.</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="touch fc-profile">
        <h1 className="pvisually-hidden" tabIndex={-1}>Opening a family profile</h1>
        <Masthead title="Family Cards" />
        {notice ? <p className="fc-ground-note" aria-live="polite">{notice}</p> : null}
      </main>
    );
  }

  const { person, people, activity } = data;

  return (
    <main className="touch fc-profile" aria-label={`${person.name}'s family card`}>
      <h1 className="pvisually-hidden" ref={headingRef} tabIndex={-1}>
        {person.name}'s family profile
      </h1>
      <Masthead title={person.name} sub={familyLine(person, people)} />
      <div className="fc-ground-actions">
        <button className="fc-back" type="button" onClick={() => back('/family', go)}>← back to the family</button>
      </div>

      <div className="fc-profile-stack">
        <section className="card fc-profile-card" aria-labelledby="fc-facts">
          <div className="fc-profile-glyph" aria-hidden="true">{person.glyph}</div>
          <h2 id="fc-facts">Their facts</h2>
          <dl className="fc-facts">
            <div><dt>Birthday</dt><dd>{formatBirthday(person.birthday)}</dd></div>
            <div><dt>Joined</dt><dd>{formatJoined(person.created_at)}</dd></div>
          </dl>
        </section>

        {activity ? <ProfileActivity activity={activity} /> : null}

      </div>
    </main>
  );
}

export function ProfileActivity({ activity }: { activity: ActivityPerson }) {
  const week = activity.weeks.at(-1);
  const lines = week
    ? [
        week.tasks ? `${week.tasks} ${week.tasks === 1 ? 'change' : 'changes'} in Tasks this week` : null,
        week.calendar ? `${week.calendar} calendar ${week.calendar === 1 ? 'change' : 'changes'} this week` : null,
        week.groceries ? `${week.groceries} grocery ${week.groceries === 1 ? 'change' : 'changes'} this week` : null,
        week.house ? `${week.house} house ${week.house === 1 ? 'change' : 'changes'} this week` : null,
        week.other ? `${week.other} other ${week.other === 1 ? 'change' : 'changes'} this week` : null,
      ].filter((line): line is string => line !== null)
    : [];

  return (
    <section className="card fc-profile-card fc-activity" aria-labelledby="fc-activity">
      <h2 id="fc-activity">What I’ve been up to</h2>
      {lines.length ? <ul className="fc-activity-list">{lines.map((line) => <li key={line}>{line}</li>)}</ul> : (
        <p className="fc-empty">Nothing to count here this week.</p>
      )}
    </section>
  );
}

export function formatJoined(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}
