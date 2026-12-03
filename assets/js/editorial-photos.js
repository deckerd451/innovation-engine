// Editorial photography for the Experience Presentation (pilot only).
//
// Every photo here is ILLUSTRATIVE: licensed stock photography, not a
// CharlestonHacks member, project or event. The UI always labels it as
// such ("Illustrative photo") and gives the credit. To switch to approved
// community photography, replace a file in assets/img/editorial/ (or add an
// entry) and set `kind: 'community'` with the approval record in `approval`;
// nothing else changes.
(function () {
  'use strict';
  const BASE = 'assets/img/editorial/';
  const PHOTOS = Object.freeze([
    { id: 'ravenel-bridge', file: 'ravenel-bridge.jpg', topics: ['home', 'place', 'charleston', 'projects', 'organizations', 'opportunities', 'history'],
      subject: 'Ravenel Bridge, Charleston', people: false, credit: 'David Martin', creditUrl: 'https://unsplash.com/@davidmartinjr',
      sourceUrl: 'https://unsplash.com/photos/q86md0sqdBA', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'planting-together', file: 'planting-together.jpg', topics: ['start', 'community', 'projects', 'organizations'],
      subject: 'People planting together', people: true, credit: 'Quilia', creditUrl: 'https://unsplash.com/@heyquilia',
      sourceUrl: 'https://unsplash.com/photos/qo6_mo9dsYg', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'workshop-laptops', file: 'workshop-laptops.jpg', topics: ['build', 'history', 'opportunities', 'projects'],
      subject: 'A working session', people: true, credit: 'Product School', creditUrl: 'https://unsplash.com/@productschool',
      sourceUrl: 'https://unsplash.com/photos/XZkk5xT8Xrk', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'garden-gathering', file: 'garden-gathering.jpg', topics: ['people', 'organizations', 'meet', 'history'],
      subject: 'Neighbours in a community garden', people: true, credit: 'Haberdoedas', creditUrl: 'https://unsplash.com/@haberdoedas',
      sourceUrl: 'https://unsplash.com/photos/UAVXHBmVDOQ', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'hands-seedlings', file: 'hands-seedlings.jpg', topics: ['skills', 'grow', 'start', 'projects', 'opportunities', 'history'],
      subject: 'Hands planting seedlings', people: false, credit: 'Sandie Clarke', creditUrl: 'https://unsplash.com/@honeypoppet',
      sourceUrl: 'https://unsplash.com/photos/q13Zq1Jufks', license: 'Unsplash License', kind: 'illustrative' },
  ].map(Object.freeze));

  const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const url = (photo) => BASE + photo.file;
  // A photo for a topic. With a position in a list, neighbours differ; with
  // a key (a record id) alone, the same record always gets the same photo.
  // forRecord: the card is about a real project, organization or past
  // project, so only photos with no recognisable people are used (a stock
  // photo of people must never read as that team or event).
  function pick(topic, key, position, { forRecord = false } = {}) {
    const eligible = forRecord ? PHOTOS.filter(p => p.people === false) : PHOTOS;
    const pool = eligible.filter(p => p.topics.includes(topic));
    const list = pool.length ? pool : eligible;
    if (Number.isInteger(position)) return list[position % list.length];
    return list[key == null ? 0 : hash(key) % list.length];
  }
  // forRecord: true, or the record's kind ('project', 'organization', 'opportunity').
  const label = (photo, { forRecord = false } = {}) => photo.kind === 'community' ? photo.subject
    : forRecord ? `Illustrative photo, not of this ${typeof forRecord === 'string' ? forRecord : 'project'}` : 'Illustrative photo';
  const credit = (photo) => photo.license === 'Unsplash License' ? `${photo.credit} / Unsplash` : photo.credit;
  window.EditorialPhotos = Object.freeze({ PHOTOS, pick, url, label, credit });
})();
