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
    { id: 'ravenel-bridge', file: 'ravenel-bridge.jpg', topics: ['home', 'place', 'charleston'],
      subject: 'Ravenel Bridge, Charleston', credit: 'David Martin', creditUrl: 'https://unsplash.com/@davidmartinjr',
      sourceUrl: 'https://unsplash.com/photos/q86md0sqdBA', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'planting-together', file: 'planting-together.jpg', topics: ['start', 'community', 'projects', 'organizations'],
      subject: 'People planting together', credit: 'Quilia', creditUrl: 'https://unsplash.com/@heyquilia',
      sourceUrl: 'https://unsplash.com/photos/qo6_mo9dsYg', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'workshop-laptops', file: 'workshop-laptops.jpg', topics: ['build', 'history', 'opportunities', 'projects'],
      subject: 'A working session', credit: 'Product School', creditUrl: 'https://unsplash.com/@productschool',
      sourceUrl: 'https://unsplash.com/photos/XZkk5xT8Xrk', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'garden-gathering', file: 'garden-gathering.jpg', topics: ['people', 'organizations', 'meet', 'history'],
      subject: 'Neighbours in a community garden', credit: 'Haberdoedas', creditUrl: 'https://unsplash.com/@haberdoedas',
      sourceUrl: 'https://unsplash.com/photos/UAVXHBmVDOQ', license: 'Unsplash License', kind: 'illustrative' },
    { id: 'hands-seedlings', file: 'hands-seedlings.jpg', topics: ['skills', 'grow', 'start', 'projects', 'opportunities', 'history'],
      subject: 'Hands planting seedlings', credit: 'Sandie Clarke', creditUrl: 'https://unsplash.com/@honeypoppet',
      sourceUrl: 'https://unsplash.com/photos/q13Zq1Jufks', license: 'Unsplash License', kind: 'illustrative' },
  ].map(Object.freeze));

  const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const url = (photo) => BASE + photo.file;
  // A photo for a topic. With a position in a list, neighbours differ; with
  // a key (a record id) alone, the same record always gets the same photo.
  function pick(topic, key, position) {
    const pool = PHOTOS.filter(p => p.topics.includes(topic));
    const list = pool.length ? pool : PHOTOS;
    if (Number.isInteger(position)) return list[position % list.length];
    return list[key == null ? 0 : hash(key) % list.length];
  }
  const label = (photo) => photo.kind === 'community' ? photo.subject : 'Illustrative photo';
  const credit = (photo) => `${photo.credit} / Unsplash`;
  window.EditorialPhotos = Object.freeze({ PHOTOS, pick, url, label, credit });
})();
