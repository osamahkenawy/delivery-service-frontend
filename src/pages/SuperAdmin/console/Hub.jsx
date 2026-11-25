/**
 * Hub: a console page whose tabs show older super admin pages inside the new frame (Messages, Website).
 *
 *   <Hub title="Messages" sub="Tell every company about news, or email the ones you pick"
 *     tabs={[{ key: 'announcements', label: 'Announcements', element: <SuperAdminAnnouncements /> },
 *            { key: 'emails', label: 'Emails to companies', element: <SuperAdminEmailTemplates /> }]} />
 *
 * The open tab is kept in ?tab= (none means the first tab). An optional `count` on a tab shows next to its label.
 */
import { useSearchParams } from 'react-router-dom';
import { PageHead, Tabs } from './kit';

export default function Hub({ title, sub, tabs = [] }) {
  const [params, setParams] = useSearchParams();
  const list = Array.isArray(tabs) ? tabs.filter((t) => t && t.key) : [];
  const first = list[0]?.key;
  const active = list.find((t) => t.key === params.get('tab')) || list[0];

  // A new tab starts clean: query values of the page that was open belong to that page
  const pick = (key) => setParams(key === first ? {} : { tab: key }, { replace: true });

  return (
    <>
      <PageHead title={title} sub={sub} />
      {list.length > 0 && (
        <Tabs items={list.map(({ key, label, count }) => ({ key, label, count }))} value={active.key} onChange={pick}
          label={title ? `${title} sections` : 'Sections'} />
      )}
      {active && (
        <div className="sx-legacy" role="tabpanel" aria-label={active.label} key={active.key}>
          {active.element}
        </div>
      )}
    </>
  );
}
