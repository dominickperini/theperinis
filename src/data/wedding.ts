// All wedding facts live here. Change a value in this file and every page
// uses the new value.

export const wedding = {
  couple: { first: 'Dominick', second: 'Sarah', lastName: 'Perini' },
  date: 'Sunday, September 5, 2027',
  dateISO: '2027-09-05T16:00:00-06:00', // Change the time when the ceremony time is known.
  city: 'Indian Hills, Colorado',
  venue: {
    name: 'Dunafon Castle',
    address: '24020 SH-74, Indian Hills, CO 80454',
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=Dunafon+Castle+24020+SH-74+Indian+Hills+CO+80454',
  },
  rsvpDeadline: 'Thursday, July 1, 2027',
  contactEmail: '', // Empty = the pages tell guests to send a message to the two of you.
  hashtag: '', // Example: '#ThePerinis'
};

// Our milestones, oldest first. To add a travel story, copy one block and put it
// in the correct place by date. "text" can be empty.
export const story = [
  { title: 'We met', date: 'October 7, 2022', text: '' },
  { title: 'We started dating', date: 'October 21, 2022', text: '' },
  { title: 'We moved into our house in Broomfield', date: 'Thanksgiving 2024', text: '' },
  { title: 'We got engaged', date: 'July 10, 2025', text: '' },
  { title: 'We adopted our dog, Sapporo', date: 'January 6, 2026', text: '' },
  { title: 'We get married', date: 'September 5, 2027', text: 'At Dunafon Castle. We hope to see you there!' },
];

// Where a fact is not known yet, the text says "To be determined".
// An event with no time: leave "time" empty.
export const schedule = [
  {
    day: 'Saturday, September 4, 2027',
    events: [
      { time: '', name: 'To be determined', place: '', details: 'We will put the plans for Saturday here.' },
    ],
  },
  {
    day: 'Sunday, September 5, 2027',
    events: [
      { time: '', name: 'Ceremony', place: 'Dunafon Castle', details: 'Time: to be determined' },
      { time: '', name: 'Cocktail hour', place: 'Dunafon Castle', details: 'Time: to be determined' },
      { time: '', name: 'Dinner and dancing', place: 'Dunafon Castle', details: 'Time: to be determined' },
    ],
  },
];

export const travel = {
  airports: [
    { name: 'Denver International Airport (DEN)', note: 'Dunafon Castle is about 25 minutes by car from Denver.' },
  ],
  // "address", "note" and "url" can be empty.
  hotels: [
    {
      name: 'To be determined',
      address: '',
      note: 'We will put the hotels here when we know them.',
      url: '',
    },
  ],
  gettingAround:
    'You need a car or a ride. From Denver, go to Morrison, then go west on Highway 74 through Bear Creek Canyon. Parking and shuttles: to be determined.',
  // Places to eat or visit near the hotels. Empty = the line does not show.
  thingsToDo: [] as string[],
};

export const registry = {
  intro: 'Your presence at our wedding is the best gift.',
  // A link with an empty "url" shows as plain text.
  links: [
    { name: 'Registry: to be determined', url: '' },
  ],
};

export const faq = [
  { q: 'What is the dress code?', a: 'To be determined.' },
  { q: 'Can I bring a guest?', a: 'Your invitation shows the number of seats that we saved for you. Please RSVP only for these seats.' },
  { q: 'Are children welcome?', a: 'To be determined.' },
  { q: 'Is the venue indoors or outdoors?', a: 'To be determined.' },
  { q: 'Is there parking at the venue?', a: 'To be determined.' },
  { q: 'When must I RSVP?', a: `Please RSVP by ${wedding.rsvpDeadline}.` },
  {
    q: 'Who do I contact with questions?',
    a: wedding.contactEmail ? `Send an email to ${wedding.contactEmail}.` : 'Send a message to Dominick or Sarah.',
  },
];

export const nav = [
  { href: '/wedding', label: 'Home' },
  { href: '/wedding/details', label: 'Details' },
  { href: '/wedding/rsvp', label: 'RSVP' },
];
