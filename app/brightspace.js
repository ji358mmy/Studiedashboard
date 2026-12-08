/*
 * Brightspace-scherm: snelle links en een kort overzicht uit Brightspace.
 * De dagelijkse run (7:39) vult `news`, `feedback` en `files` en zet `updatedAt`.
 * De vaste links (`links`) mag de run ook aanvullen (bijvoorbeeld een nieuwe weekmodule).
 *
 * Openbare repository: GEEN cijfers, geen inhoud van feedback, geen namen van docenten of
 * medestudenten. Bij feedback alleen de titel van de opdracht en dat er feedback klaarstaat.
 *
 * links:    [{ group, title, url, note? }]           group = kop waaronder de link staat
 * news:     [{ date: 'YYYY-MM-DD', course, title, text?, url? }]   aankondigingen
 * feedback: [{ date: 'YYYY-MM-DD', course, title, status, url? }]  status: korte tekst, bijv. 'Feedback staat klaar'
 * files:    [{ date: 'YYYY-MM-DD', course, title, url? }]          nieuwe bestanden/dia's in Inhoud
 */
window.SD_BRIGHTSPACE = {
  updatedAt: '',
  links: [
    { group: 'Partner Selection', title: 'Startpagina van de cursus', url: 'https://brightspace.avans.nl/d2l/home/310600' },
    { group: 'Partner Selection', title: 'Inhoud (weken, dia\'s, opdrachten)', url: 'https://brightspace.avans.nl/d2l/le/content/310600/Home' },
    { group: 'Partner Selection', title: 'Inleveren (opdrachtmappen)', url: 'https://brightspace.avans.nl/d2l/lms/dropbox/user/folders_list.d2l?ou=310600', note: 'Hier zie je ook of je iets hebt ingeleverd en of er feedback is.' },
    { group: 'Partner Selection', title: 'Aankondigingen', url: 'https://brightspace.avans.nl/d2l/lms/news/main.d2l?ou=310600' },
    { group: 'Partner Selection', title: 'Cijfers en feedback', url: 'https://brightspace.avans.nl/d2l/lms/grades/my_grades/main.d2l?ou=310600' },
    { group: 'Partner Selection', title: 'Quizzen', url: 'https://brightspace.avans.nl/d2l/lms/quizzing/user/quizzes_list.d2l?ou=310600' },
    { group: 'Partner Selection', title: 'Kalender', url: 'https://brightspace.avans.nl/d2l/le/calendar/310600' },
    { group: 'Templates en regels', title: 'PPD portfolio format (template)', url: 'https://brightspace.avans.nl/d2l/le/content/310600/viewContent/2223005/View', note: 'PPD (LO2): portfolio inleveren in week 6.' },
    { group: 'Templates en regels', title: 'Research Document (template)', url: 'https://brightspace.avans.nl/d2l/le/content/310600/viewContent/2246316/View' },
    { group: 'Templates en regels', title: 'Regels voor AI-gebruik (Academieplein)', url: 'https://brightspace.avans.nl/d2l/le/content/80834/viewContent/1511766/View' },
    { group: 'Overig', title: 'Brightspace startpagina (alle cursussen)', url: 'https://brightspace.avans.nl/d2l/home' },
    { group: 'Overig', title: 'Sustainable Futures (blok 1)', url: 'https://brightspace.avans.nl/d2l/home/310599' },
    { group: 'Overig', title: 'AvansOne (rooster, inschrijven keuzevakken)', url: 'https://avans.one/' }
  ],
  news: [],
  feedback: [],
  files: []
};
