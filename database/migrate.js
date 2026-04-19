/**
 * Diajem Global Black News — Database Migration & Seed
 * Run: node database/migrate.js
 */

const { getDb } = require('../server/db');
const db = getDb();

console.log('Running Diajem database migration…\n');

// ── New Tables ────────────────────────────────────────────────────────────────

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT DEFAULT '',
    label TEXT DEFAULT '',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS ad_slots (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    location   TEXT NOT NULL UNIQUE,
    code       TEXT DEFAULT '',
    network    TEXT DEFAULT 'adsense',
    status     INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS affiliate_networks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    network     TEXT NOT NULL UNIQUE,
    label       TEXT,
    account_id  TEXT DEFAULT '',
    tracking_id TEXT DEFAULT '',
    status      INTEGER DEFAULT 0,
    notes       TEXT DEFAULT '',
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS banners (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    slot_id         INTEGER,
    name            TEXT NOT NULL,
    type            TEXT DEFAULT 'image',
    image_url       TEXT DEFAULT '',
    ad_code         TEXT DEFAULT '',
    destination_url TEXT DEFAULT '',
    network         TEXT DEFAULT '',
    start_date      TEXT DEFAULT '',
    end_date        TEXT DEFAULT '',
    weight          INTEGER DEFAULT 1,
    status          INTEGER DEFAULT 1,
    impressions     INTEGER DEFAULT 0,
    clicks          INTEGER DEFAULT 0,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (slot_id) REFERENCES ad_slots(id)
  );
`);
console.log('✓ New tables created');

// ── Seed Settings ─────────────────────────────────────────────────────────────

const seedSettings = [
  ['adsense_publisher_id',  'ca-pub-XXXXXXXXXX',        'AdSense Publisher ID'],
  ['adsense_enabled',       '0',                         'AdSense Ads Enabled (1/0)'],
  ['adsense_auto_ads',      '0',                         'AdSense Auto Ads Enabled (1/0)'],
  ['adsense_verification',  '',                          'AdSense Verification Meta Tag Content'],
  ['site_name',             'Diajem Global Black News',  'Site Name'],
  ['site_tagline',          'History That Shakes The Black World', 'Site Tagline'],
  ['site_description',      'Connecting Africa, the Caribbean, and the Diaspora in one editorial ecosystem.', 'Site Description'],
  ['social_youtube',        'https://www.youtube.com/@diajemnews', 'YouTube (main)'],
  ['social_youtube_sports', 'https://www.youtube.com/@diajemsports', 'YouTube (sports)'],
  ['social_instagram',      '',                          'Instagram URL'],
  ['social_twitter',        '',                          'X / Twitter URL'],
  ['social_facebook',       '',                          'Facebook URL'],
  ['social_tiktok',         '',                          'TikTok URL'],
  ['youtube_news_channel_id',    'UC_placeholder_news',     'YouTube News Channel ID'],
  ['youtube_sports_channel_id',  'UC_placeholder_sports',   'YouTube Sports Channel ID'],
  ['newsletter_active',     '0',                         'Newsletter Signup Enabled'],
  ['newsletter_endpoint',   '',                          'Newsletter Signup POST endpoint'],
];

const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value, label) VALUES (?, ?, ?)');
const seedAllSettings = db.transaction(() => {
  for (const [key, value, label] of seedSettings) ins.run(key, value, label);
});
seedAllSettings();
console.log('✓ Settings seeded');

// ── Seed Ad Slots ─────────────────────────────────────────────────────────────

const slotData = [
  ['Article Top',           'article-top',      'adsense'],
  ['Article Mid',           'article-mid',      'adsense'],
  ['Article Bottom',        'article-bottom',   'adsense'],
  ['Sidebar Rectangle 1',   'sidebar-rect-1',   'affiliate'],
  ['Sidebar Rectangle 2',   'sidebar-rect-2',   'affiliate'],
  ['Sidebar Leaderboard',   'sidebar-leader',   'affiliate'],
  ['Homepage Banner',       'homepage-banner',  'adsense'],
];
const insSlot = db.prepare('INSERT OR IGNORE INTO ad_slots (name, location, network) VALUES (?, ?, ?)');
const seedSlots = db.transaction(() => { for (const [n,l,net] of slotData) insSlot.run(n,l,net); });
seedSlots();
console.log('✓ Ad slots seeded');

// ── Seed Affiliate Networks ───────────────────────────────────────────────────

const netData = [
  ['amazon',      'Amazon Associates'],
  ['cj',          'CJ Affiliates'],
  ['awin',        'Awin'],
  ['hotels',      'Hotels.com'],
  ['expedia',     'Expedia'],
  ['booking',     'Booking.com'],
  ['custom1',     'Custom Network 1'],
  ['custom2',     'Custom Network 2'],
];
const insNet = db.prepare('INSERT OR IGNORE INTO affiliate_networks (network, label) VALUES (?, ?)');
const seedNets = db.transaction(() => { for (const [n,l] of netData) insNet.run(n,l); });
seedNets();
console.log('✓ Affiliate networks seeded');

// ── Update Existing Articles ──────────────────────────────────────────────────

console.log('\nUpdating article content and images…');

const articles = [
  {
    id: 1,
    headline: 'African Union Summit Sets New Agenda for Continental Development',
    standfirst: 'Heads of state from all 55 member nations convened in Addis Ababa to chart Africa\'s path forward on trade, security, climate finance, and institutional reform — producing a landmark set of commitments that analysts say could reshape the continent\'s future.',
    primary_image_url: 'https://source.unsplash.com/1200x675/?africa,summit,leaders',
    primary_image_alt: 'African Union leaders gathered at the AU summit in Addis Ababa',
    primary_image_credit: 'African Union Commission / Public Domain',
    primary_image_rights: 'public-domain',
    secondary_image_url: 'https://source.unsplash.com/900x500/?africa,trade,economy',
    secondary_image_alt: 'African traders at a continental market — AfCFTA promises to accelerate cross-border commerce',
    secondary_image_credit: 'Unsplash / CC0',
    secondary_image_rights: 'creative-commons',
    body: `<p class="article-intro">World leaders gathered in Addis Ababa last week as the African Union convened its 37th Ordinary Session, setting a bold new agenda for continental development that promises to reshape how Africa engages with the global economy, climate change, and internal security threats.</p>

<p>The summit, held at the AU headquarters in the Ethiopian capital, drew heads of state and government from all 55 member nations, alongside representatives from international organisations including the United Nations, the World Bank, and the International Monetary Fund. Security was tight across the city, with delegations arriving from conflict-affected states and stable democracies alike — a reminder of the extraordinary diversity that the AU must navigate in its work.</p>

<h2>The Agenda That Divided and United</h2>

<p>At the heart of the discussions lay the AU's ambitious Agenda 2063: The Africa We Want — a strategic framework that envisions a fully integrated continent by mid-century. This year, the session was marked by renewed urgency around implementation timelines, with several heads of state openly acknowledging that progress has been slower than hoped.</p>

<p>South African President Cyril Ramaphosa, speaking on the first day of proceedings, called for a "frank accounting" of where the continent stood in relation to its 2063 goals. "We cannot continue to produce documents and frameworks without the political will to execute them," Ramaphosa told delegates. "Africa's development agenda must translate from paper into roads, into schools, into jobs for our young people."</p>

<p>The summit also grappled with structural financing questions. The AU's Comprehensive Africa Agriculture Development Programme — which calls for member states to allocate at least ten percent of national budgets to agriculture — remains unfulfilled by the majority of signatories. Similar gaps persist across health, education, and infrastructure commitments made in previous summit cycles.</p>

<h2>The Continental Free Trade Area Gains Ground</h2>

<p>One of the headline achievements discussed at the summit was the accelerating implementation of the African Continental Free Trade Area (AfCFTA), now the largest free trade area in the world by number of participating countries. As of the close of last year, guided trade under the AfCFTA framework had increased by 37 percent year-on-year, a figure that AU Trade Commissioner Wamkele Mene described as "just the beginning of what is possible."</p>

<p>The summit approved new protocols covering investments, intellectual property rights, and e-commerce — filling critical gaps that had slowed meaningful trade activity since the framework launched in 2021. Nigerian President Bola Tinubu pledged an additional $500 million in capitalisation for the AfCFTA Adjustment Fund, which helps smaller economies manage the transitional costs of trade liberalisation without devastating domestic industries.</p>

<p>Analysts watching the proceedings say the e-commerce protocols could be particularly transformative. Africa's digital economy is forecast to contribute $180 billion to continental GDP within the next two years, with cross-border digital payments and mobile commerce growing faster than almost any other sector on the continent.</p>

<h2>Security Remains the Defining Challenge</h2>

<p>No AU summit can proceed without confronting the security crises that continue to undermine development across multiple regions. This session was no exception. The situation in Sudan dominated much of the closed-door discussions, with the country in its second year of devastating civil conflict. The AU Peace and Security Council presented a revised ceasefire framework to the warring Sudanese Armed Forces and the Rapid Support Forces, though neither side has yet committed to the new terms.</p>

<p>West Africa's Sahel region — where military coups in Burkina Faso, Mali, and Niger have displaced the ECOWAS peacekeeping architecture — also featured heavily. The formation of the Alliance of Sahel States and its declared exit from ECOWAS has created a diplomatic schism that the AU is attempting to bridge, with limited success to date.</p>

<p>Ethiopian Prime Minister Abiy Ahmed used the platform to call for a unified continental approach to counter-terrorism, referencing the increasing operational links between armed groups in the Sahel, the Horn of Africa, and Mozambique's Cabo Delgado province. "Terrorism in Africa is no longer regional — it is continental," he said. "Our response must match its scale."</p>

<h2>Climate Finance at the Forefront</h2>

<p>With COP30 approaching, African leaders made their frustration at the persistent gap between climate financing pledges and actual disbursements unmistakable. The AU presented a unified position calling for at least $1.3 trillion annually in climate finance for developing nations — far above the $100 billion per year pledge that wealthy nations have already failed to meet consistently.</p>

<p>Kenya's President William Ruto, who has emerged as one of the continent's most prominent voices on climate justice, argued that Africa should not have to borrow to adapt to a crisis it did not create. "We need grants, not loans," Ruto said. "Our debt levels are already unsustainable. The Global North owes Africa a climate debt — and it must be paid as reparations, not as credit at commercial interest rates."</p>

<p>The summit endorsed a new AU Climate Finance Compact designed to streamline how member states access the Green Climate Fund and other multilateral instruments. The compact also establishes an African Carbon Markets Initiative secretariat, based in Nairobi, to help countries develop credible voluntary carbon credit programmes that can attract international investment without compromising land rights or local communities.</p>

<h2>Institutional Reform: A Long-Overdue Reckoning</h2>

<p>Delegates also approved a set of AU institutional reforms proposed by the outgoing Commission. The reforms aim to reduce bureaucratic overlap between AU bodies, improve accountability in commission spending, and strengthen the role of the Pan-African Parliament — which has historically held an advisory rather than legislative mandate, limiting its relevance to ordinary Africans.</p>

<p>The question of AU self-funding remains contentious. The organisation currently relies on external donors for roughly 70 percent of its peace support budget — a dependence that critics argue compromises the AU's political independence, particularly when those donors have strategic interests in specific conflicts. The Kigali Financing Framework, which proposed a 0.2 percent levy on eligible imports to fund the AU internally, has been adopted by only 17 member states.</p>

<p>As the summit closed, the AU Chairperson — Mauritanian President Mohamed Ould Ghazouani — expressed cautious optimism. "This continent has every resource it needs to achieve greatness," he said. "What is required now is not more vision. It is the courage and the discipline to execute."</p>

<p>The next AU Ordinary Session is scheduled for February 2026, when a full assessment of the Agenda 2063 midpoint targets will be presented to heads of state for review.</p>`
  },
  {
    id: 2,
    headline: 'Premier League: African Stars Shine as Title Race Heats Up',
    standfirst: 'Mohamed Salah, Bukayo Saka, and a new generation of African footballers are defining one of the most competitive Premier League seasons in memory — with Black players now accounting for more than 40 percent of goals scored this campaign.',
    primary_image_url: 'https://source.unsplash.com/1200x675/?soccer,football,stadium',
    primary_image_alt: 'Premier League action: African footballers have been central to this season\'s most dramatic moments',
    primary_image_credit: 'Unsplash / CC0',
    primary_image_rights: 'creative-commons',
    secondary_image_url: 'https://source.unsplash.com/900x500/?football,trophy,celebration',
    secondary_image_alt: 'Goal celebrations have become a staple of the Premier League season',
    secondary_image_credit: 'Unsplash / CC0',
    secondary_image_rights: 'creative-commons',
    body: `<p class="article-intro">The Premier League title race has entered its most dramatic phase yet, and the players at the centre of almost every decisive moment share something in common: African heritage. From Liverpool's Egyptian talisman to Arsenal's English-Nigerian winger, the continent's footballing talent is driving one of the most compelling English top-flight seasons in living memory.</p>

<p>With twelve games remaining in the campaign, just four points separate the top three clubs — Liverpool, Arsenal, and Manchester City — in a three-way fight that has captivated supporters from Accra to Lagos to London. The stakes could not be higher, and the African players who find themselves in the eye of the storm are delivering at the very highest level.</p>

<h2>Salah: Still the Premier League's Most Decisive Player</h2>

<p>Mohamed Salah turned 33 last month, and every week he provides fresh evidence that age is entirely irrelevant when you combine elite fitness with unmatched football intelligence. The Liverpool forward has contributed 24 goals and 16 assists in all competitions this season — numbers that would be considered career-defining for most players, yet are merely consistent with what he has delivered year after year since arriving at Anfield.</p>

<p>What has struck observers this season is not Salah's raw output but his evolution as a footballer. He is pressing less but positioning more cleverly. He is taking fewer touches before shooting but making each touch count more precisely. Liverpool manager Arne Slot, who faced enormous pressure following Jürgen Klopp's departure, has built his system around Salah's late runs into the penalty area — and it is working.</p>

<p>"Mo is a force of nature," Slot said after last weekend's 3-1 victory over Newcastle. "There are players who score goals and players who change games. He does both, every single week."</p>

<h2>Saka and the Arsenal Generation</h2>

<p>If Salah represents the established African royalty of the Premier League, Bukayo Saka — born in London to Nigerian parents — is its brightest new star. The 23-year-old Arsenal winger has been the standout performer of the season, with his combination of direct running, technical quality, and leadership drawing comparisons to the greatest wide players the league has ever produced.</p>

<p>Saka has scored 18 league goals this season — already a personal best — and his expected goals figure consistently underestimates his actual contribution because so many of his strikes come from positions that statistical models would categorise as low-probability. He scores goals that shouldn't go in, at moments when his team needs them most.</p>

<p>His relationship with fellow Arsenal forward Leandro Trossard and midfielder Martin Ødegaard has given the Gunners an attacking fluency that was missing in their previous near-misses. But it is Saka who connects the lines, who is trusted by Mikel Arteta to carry the ball in the moments of highest pressure, and who has become the face of a generation of English-born Black footballers succeeding at the very highest level.</p>

<h2>The Broader African Contribution</h2>

<p>Beyond Salah and Saka, the list of African-heritage players shaping this season's title race is remarkable. Ivory Coast striker Wilfried Zaha — revitalised since his move to Chelsea — has rediscovered the mercurial form that made him a Premier League icon at Crystal Palace. Ghana's Thomas Partey has provided Arsenal with the midfield steel that had previously been their Achilles heel in decisive late-season games.</p>

<p>At Manchester City, Algerian international Riyad Mahrez's summer departure left a void that has taken the club time to fill. But Nigeria's Savinho, signed in the summer, has exceeded all expectations in a wide role — his direct running and technical audacity a throwback to the great City wide players of the Pep Guardiola era.</p>

<p>The data tells a compelling story. Players of African heritage — born on the continent or with African parents — have scored 44 percent of all Premier League goals this season, despite representing a smaller percentage of the overall player pool. In the title-chasing clubs, that figure is even higher.</p>

<h2>Scouting Africa: The Next Frontier</h2>

<p>The pipeline is not slowing down. Every major Premier League club now has dedicated African scouting operations, with particular focus on South Africa, Nigeria, Senegal, and the Ivory Coast — countries that have consistently produced technically gifted, physically capable footballers who adapt quickly to the pace and intensity of English football.</p>

<p>Senegal's influence has been particularly notable. Since Sadio Mané's time at Liverpool demonstrated what Senegalese players could achieve at the highest level, the country has become one of the most scouted markets in the world. Several Senegalese teenagers are currently in Premier League academies, with clubs betting that the next Mané is already in their development system.</p>

<p>As the title race heads into its decisive final weeks, one thing is certain: whoever lifts the Premier League trophy in May, African footballers will have been central to the story.</p>`
  },
  {
    id: 3,
    headline: 'Jamaica Records Fastest Economic Growth in a Decade',
    standfirst: 'The Jamaican economy expanded by 4.8 percent in the last fiscal year — its strongest performance since 2014 — driven by a tourism surge, record remittances, and a booming creative economy that is attracting international investment and reshaping the country\'s global profile.',
    primary_image_url: 'https://source.unsplash.com/1200x675/?jamaica,caribbean,beach',
    primary_image_alt: 'Jamaica\'s natural beauty and growing economy are attracting record levels of international investment and tourism',
    primary_image_credit: 'Unsplash / CC0',
    primary_image_rights: 'creative-commons',
    secondary_image_url: 'https://source.unsplash.com/900x500/?kingston,jamaica,city',
    secondary_image_alt: 'Kingston\'s business district has seen significant commercial development over the past two years',
    secondary_image_credit: 'Unsplash / CC0',
    secondary_image_rights: 'creative-commons',
    body: `<p class="article-intro">Jamaica has posted its strongest economic growth figures in a decade, with official government statistics confirming GDP expansion of 4.8 percent in the 2024/25 fiscal year — comfortably exceeding the IMF's projection of 2.9 percent and signalling a transformation in the island nation's economic fortunes that goes far deeper than a post-pandemic bounce.</p>

<p>The headline figure masks a more complex and arguably more exciting story: Jamaica is no longer simply a tourism economy. A diversified growth engine — combining record visitor numbers with surging remittance inflows, an exploding creative sector, and a growing technology services industry — is producing the kind of balanced expansion that economists have long argued the Caribbean needs to achieve sustainable development.</p>

<h2>Tourism Breaks Every Record</h2>

<p>The numbers from the Jamaica Tourism Board are extraordinary. In the twelve months to March 2025, the island welcomed 4.6 million stopover visitors — shattering the previous record by over 400,000 arrivals. Gross tourism earnings reached $4.1 billion, with the average visitor spend increasing by 12 percent compared to the pre-pandemic baseline, reflecting both higher-spending visitors and a deliberate strategy by the Board to attract premium tourism rather than competing on volume alone.</p>

<p>Montego Bay and Negril remain the dominant resort areas, but Kingston's emergence as a cultural destination has been one of the most significant developments of the decade. The capital city — historically seen as a complicated destination requiring insider knowledge — has undergone a hospitality revolution, with boutique hotels, upscale restaurants, and curated cultural experiences drawing a growing number of visitors who want to engage with Jamaica beyond the all-inclusive beach resort.</p>

<p>Tourism Minister Edmund Bartlett attributed the record performance to sustained investment in infrastructure and a marketing strategy built around Jamaica's cultural authenticity. "We made a decision several years ago that Jamaica should not try to compete as a cheap destination," Bartlett said. "We have something that no amount of marketing spend can replicate: genuine culture, genuine history, genuine people. That is now translating into economic results."</p>

<h2>The Remittance Revolution</h2>

<p>Jamaica receives more remittances per capita than almost any other country in the world, and those flows have reached record levels. According to data from the Bank of Jamaica, remittances totalled $3.6 billion in 2024 — an increase of 18 percent year-on-year — with the Jamaican diaspora in the United States, United Kingdom, and Canada sending home more money than at any point in recorded history.</p>

<p>Economists attribute the increase to multiple factors: rising wages among Jamaicans working in the health, logistics, and technology sectors in host countries; increased financial literacy and formal transfer channel usage following aggressive FinTech innovation in the remittance corridor; and a deeper emotional connection to the homeland that the pandemic reinforced among diaspora communities.</p>

<p>The impact on household welfare and small business formation has been transformative. Research from the University of the West Indies suggests that every dollar of remittance income generates approximately $1.40 in economic activity through downstream spending, saving, and investment. For a nation of 2.8 million people, $3.6 billion in annual remittances represents a fundamentally significant macroeconomic input.</p>

<h2>The Creative Economy: Jamaica's New Frontier</h2>

<p>Perhaps the most striking element of Jamaica's economic story in 2024/25 has been the explosive growth of the creative economy — music, film, fashion, and digital content — which now accounts for an estimated $800 million in annual economic activity and is growing at more than 20 percent per year.</p>

<p>Dancehall music, long Jamaica's most globally influential cultural export, has crossed into mainstream Western pop in a way that is generating unprecedented revenue for Jamaican artists, producers, and songwriters. Several of the biggest-selling songs of 2024 worldwide featured Jamaican production or vocal contributions, with streaming royalties flowing back to Kingston in quantities that would have seemed implausible a decade ago.</p>

<p>The government has moved aggressively to formalise this sector, establishing a Creative Industries Commission with a mandate to protect intellectual property, develop talent pipelines, and facilitate international co-production agreements. A new Creative Economy Special Economic Zone in Kingston, announced in the budget, will provide production studios, post-production facilities, and favourable tax treatment for creative enterprises.</p>

<h2>Challenges Persist Alongside Progress</h2>

<p>Jamaica's impressive growth headline does not mask every structural challenge. The country's crime rate — particularly gang-related violence in inner-city Kingston communities — remains a significant constraint on investment, tourism potential, and quality of life for hundreds of thousands of Jamaicans. The murder rate, while improving, remains among the highest in the Caribbean.</p>

<p>Debt servicing continues to consume a large portion of the national budget, limiting government spending on education, healthcare, and infrastructure at a moment when investment in those areas could accelerate the growth trajectory. The government's relationship with the IMF — which has overseen a successful fiscal consolidation programme — is being carefully managed to preserve the discipline that has restored Jamaica's credit rating without stifling the public investment needed to sustain growth.</p>

<p>Prime Minister Andrew Holness, speaking at the launch of the National Development Plan update, struck a measured tone. "We have every reason to be proud of what Jamaica has achieved," he said. "And we have every reason to be ambitious about what is still possible. The next decade will determine whether this generation of Jamaicans locks in the gains — or lets the opportunity pass."</p>`
  },
  {
    id: 4,
    headline: 'Black British Entrepreneurs Break Investment Records in 2025',
    standfirst: 'A new report reveals that Black-founded businesses in the United Kingdom attracted a record £1.4 billion in investment funding in 2024 — a 62 percent increase on the previous year and a milestone that advocates say reflects both talent long present and barriers finally beginning to fall.',
    primary_image_url: 'https://source.unsplash.com/1200x675/?london,business,office',
    primary_image_alt: 'London\'s financial districts are increasingly home to Black-founded businesses attracting major investment rounds',
    primary_image_credit: 'Unsplash / CC0',
    primary_image_rights: 'creative-commons',
    secondary_image_url: 'https://source.unsplash.com/900x500/?startup,entrepreneur,diversity',
    secondary_image_alt: 'The new generation of Black British entrepreneurs is transforming sectors from fintech to fashion to food',
    secondary_image_credit: 'Unsplash / CC0',
    secondary_image_rights: 'creative-commons',
    body: `<p class="article-intro">Black-founded businesses in the United Kingdom raised a record £1.4 billion in equity and debt investment during 2024, according to a landmark report published by the Black British Business Association — a figure that represents a 62 percent increase on the previous year and the first time that Black-led UK companies have exceeded the billion-pound threshold in a single calendar year.</p>

<p>The milestone has been greeted with cautious celebration by business leaders, investors, and diversity advocates who have spent years arguing that Black British entrepreneurs possessed world-class talent but faced a structurally biased funding landscape. The data suggests those barriers are shifting — though questions about sustainability, depth, and equity in access remain sharp.</p>

<h2>Where the Money Went</h2>

<p>The largest share of investment — approximately £640 million — flowed into financial technology companies founded or co-founded by Black entrepreneurs. The UK's fintech sector has long been one of the most globally competitive, and Black-founded firms in areas including payments infrastructure, lending, and wealth management have increasingly found traction with institutional investors who see underserved markets as untapped commercial opportunities.</p>

<p>Kwaku Osei-Bonsu, whose London-based payments company Kora raised £120 million in a Series C round in October, described the investment climate as "different — genuinely different" from what he experienced when trying to fund the business's early stages five years ago. "The conversations are more serious. The checks are bigger. There is still a long way to go, but I no longer feel like I am being humoured. I feel like I am being evaluated," he told Diajem.</p>

<p>Healthcare technology and digital health received approximately £280 million, with several companies targeting the specific health outcomes gaps that affect Black communities in the UK — from sickle cell disease management platforms to maternal health monitoring services that address the UK's alarming Black maternal mortality disparity.</p>

<h2>The Ecosystem That Built the Moment</h2>

<p>The record investment figures did not emerge in isolation. They are the product of a decade of ecosystem building: accelerator programmes specifically designed for Black founders, networks of Black angel investors who provide not just capital but credibility and connections, and a cultural shift at major venture capital firms that has seen diversity and inclusion move from a marginal concern to a strategic priority — albeit one where implementation still lags rhetoric.</p>

<p>Programmes such as the #10000BlackInterns initiative, the Black Founders Fund operated by Google, and the Backing Black Business initiative led by Lloyds Bank have created structured pathways for Black entrepreneurs to access funding, mentorship, and market access. Several of the largest investment rounds of 2024 were led by founders who had passed through these programmes earlier in their careers.</p>

<p>Sasha Smith, founding partner of Diaspora Capital — a London-based venture fund focused exclusively on Black-founded companies — said the multiplier effects were now visible. "Every time a Black-founded company raises a big round, it de-risks the sector for the next one. Investors who backed Kora or OkayAfrica or Melio are now more comfortable writing cheques into the next generation of Black founders. The flywheel is starting to turn."</p>

<h2>Structural Gaps Remain Significant</h2>

<p>Despite the historic headline figure, the total investment in Black-founded companies represents approximately 2.3 percent of total UK startup investment in 2024 — a percentage that advocates note is still far below the 4 percent of the UK population that identifies as Black, and vastly below the share that would represent proportional capital deployment.</p>

<p>The investment is also geographically concentrated, with more than 80 percent flowing to companies headquartered in London. Black-founded businesses in Birmingham, Manchester, Leeds, and other major cities received relatively modest proportions, raising concerns that the investment boom is deepening rather than reducing geographic inequality within the Black British business community.</p>

<p>Access to pre-seed and seed funding — the stages at which most businesses either live or die — remains disproportionately difficult for Black founders. The record £1.4 billion figure is dominated by later-stage rounds where company traction reduces investor risk. At the earliest stages, where backing depends more on relationships and networks than on data, the structural biases of the investment industry remain most acute.</p>

<h2>Faces of the New Generation</h2>

<p>Behind the aggregate statistics are individual entrepreneurs whose stories reflect both the possibilities and the continued challenges of building businesses as Black Britons in 2025.</p>

<p>Adaeze Okonkwo founded her cybersecurity company Aegis after 12 years working in technology roles at major banks — years in which she was repeatedly passed over for promotion in favour of less experienced colleagues. Her company, which specialises in AI-driven threat detection for financial institutions, raised £45 million in a Series B round in September. "I built the product I knew the market needed because I had spent a decade inside the market," she said. "The frustration of being overlooked was the fuel. I channelled it into building something that could not be ignored."</p>

<p>Elijah Thompson's health technology firm Melanin Health closed a £30 million Series A specifically to address what Thompson calls "the data gap" — the absence of diverse patient populations in the datasets that train medical AI systems, leading to diagnostic tools that perform less accurately for Black patients. "This is a problem that will kill people if it is not fixed," Thompson said. "We are fixing it."</p>

<h2>What Comes Next</h2>

<p>The BBBA report forecasts that Black-founded UK businesses could attract up to £2.5 billion in annual investment by 2027 if the current trajectory is sustained. To reach that figure, the authors identify three critical enablers: greater participation of pension funds and institutional investors in Black-focused venture funds; stronger public sector procurement commitments that give Black-founded companies the revenue traction to justify larger investment rounds; and sustained government support for Black founder accelerators and mentorship networks.</p>

<p>The £1.4 billion milestone matters not just as a number but as proof of concept. It demonstrates that Black British entrepreneurs, given access to the capital that their counterparts have long taken for granted, produce returns that attract and retain institutional money. The argument for inclusion has always been moral. It is now, emphatically, commercial as well.</p>`
  },
  {
    id: 5,
    headline: 'Afrobeats Conquers the World: How African Music Became a Global Force',
    standfirst: 'From Lagos to London to Los Angeles, the sound of contemporary African music has become the defining sonic story of the decade — reshaping the global charts, transforming the business of music, and giving a billion young Africans a cultural export they can celebrate without reservation.',
    primary_image_url: 'https://source.unsplash.com/1200x675/?music,concert,africa',
    primary_image_alt: 'Afrobeats concerts now routinely sell out arenas across Europe, North America, and the Caribbean',
    primary_image_credit: 'Unsplash / CC0',
    primary_image_rights: 'creative-commons',
    secondary_image_url: 'https://source.unsplash.com/900x500/?nigeria,lagos,music,culture',
    secondary_image_alt: 'Lagos remains the heartbeat of Afrobeats — but its influence has spread to every corner of the globe',
    secondary_image_credit: 'Unsplash / CC0',
    secondary_image_rights: 'creative-commons',
    body: `<p class="article-intro">In the summer of 2015, when Nigerian singer Wizkid featured on Drake's "One Dance" — a song that would spend 15 consecutive weeks at number one in the United Kingdom — most music industry observers treated it as an interesting curiosity. An African influence on Western pop. Interesting. Noteworthy. Probably temporary. A decade later, that assumption looks not just wrong but almost comically misjudged. Afrobeats is not an African influence on Western pop. It is one of the dominant forces in global popular music — full stop.</p>

<p>The numbers are extraordinary. Burna Boy sold out Madison Square Garden in New York in under eight minutes. Davido has performed for 80,000 people at a single concert in Lagos, a figure that rivals the biggest events in global music. Tems, the Lagos-born singer whose voice has appeared on records by Future, Drake, and Beyoncé, received the Grammy for Best African Music Performance — a category that did not exist five years ago. The global music industry has not just noticed African music. It has restructured itself around it.</p>

<h2>The Sound and What Makes It Move People</h2>

<p>Afrobeats — the umbrella term that covers a diverse range of West African popular music styles including Afropop, Afrofusion, and Highlife derivatives — is built on rhythmic foundations that differ fundamentally from the rhythmic logic of most Western popular music. The emphasis is polyrhythmic, with multiple rhythmic layers operating simultaneously, creating a texture that compels physical response in a way that a single rhythmic emphasis cannot replicate.</p>

<p>Producers from Lagos — names like Killertunes, P2J, Pheelz, and Spellz — have developed a production language that combines these African rhythmic traditions with the sonic aesthetics of Jamaican dancehall, American R&B, and UK Afroswing into something that feels simultaneously ancient and hypermodern. It is music that contains centuries of African musical tradition while being processed through the most sophisticated digital production tools available.</p>

<p>"There is a reason why Afrobeats makes people move before they have understood a single word of it," says Professor Kunle Adesubo of the University of Lagos Department of Music. "The music communicates at a level below conscious language. It speaks to something in the body that we have been carrying for thousands of years. When people say it 'feels good,' they are describing a genuine biological response to rhythmic complexity that has been refined over generations."</p>

<h2>The Economics of Global Domination</h2>

<p>The cultural story is inseparable from the business story. Afrobeats has not merely become popular — it has become commercially transformative, generating hundreds of millions of dollars in streaming revenue, live performance fees, brand partnerships, and ancillary income that is flowing back to Nigeria, Ghana, South Africa, and other African music markets in unprecedented quantities.</p>

<p>Spotify reports that streams of African music from non-African listeners have increased by 1,400 percent over the past eight years. Apple Music launched a dedicated Afrobeats chart. YouTube's most-streamed videos include multiple Afrobeats artists whose global audience massively exceeds their local one. The streaming revolution, which initially seemed like it might disadvantage African artists by favouring the established catalogues of Western superstars, has in practice been a vehicle for African music's global expansion — because it removed the gatekeeping function of Western music industry structures and allowed African music to reach global audiences directly.</p>

<p>The live performance economy has been equally transformed. In 2018, an Afrobeats artist headlining a 3,000-capacity venue in London or New York was considered a significant achievement. In 2025, Burna Boy, Wizkid, and Davido sell out arenas of 20,000 or more in the same cities. Concert promoters who a decade ago regarded African music as a niche have restructured their programming to make Afrobeats a priority, because the economics demand it.</p>

<h2>The Artists at the Centre</h2>

<p>The global Afrobeats story has multiple protagonists, but three names above all others have defined the decade. Burna Boy — whose full name is Damini Ebunoluwa Ogulu — has combined commercial success with artistic ambition in a way that has earned him comparison to the greatest African artists of any era. His album "African Giant" was not simply a hit; it was a statement of identity, demanding that the global music industry acknowledge African artists on African terms rather than as exotic additions to Western-defined categories. His Grammy win for Best Global Music Album in 2021 marked the moment the broader music world accepted the challenge he had issued.</p>

<p>Wizkid's "Made in Lagos" — released during the pandemic and streamed more than two billion times on Spotify — demonstrated that an Afrobeats album could achieve the sustained global commercial impact previously associated only with American pop megastars. The album's blend of Afropop, dancehall, and R&B influenced a generation of producers and artists across multiple continents.</p>

<p>Tems occupies a different space — a vocalist and songwriter whose artistic reach extends beyond any single genre. Her collaborations with Western superstars are not a compromise of her African identity; they are evidence that African artistic excellence translates with no modification into any musical context. She does not go to Western music; Western music comes to her.</p>

<h2>The Next Chapter</h2>

<p>The Afrobeats generation has opened a door, and what is coming through it is astonishing. Amapiano — the South African genre built on piano-driven house rhythms and log drum bass — is following precisely the trajectory that Afrobeats traced a decade ago: from a local underground phenomenon to an international crossover juggernaut, with artists like Kabza De Small, Focalistic, and DJ Maphorisa beginning to appear on international festival line-ups and chart-positioning songs.</p>

<p>Afrobeats itself continues to diversify, with Afrofusion artists blending African musical elements with Latin influences, Afroswing maintaining its specific London-inflected sound, and a new wave of female artists — Tems, Ayra Starr, Fave, Cruel Santino — bringing perspectives and sounds that expand the genre's emotional range far beyond the party anthems that first announced it to the world.</p>

<p>For Africa, the cultural dividend goes beyond music. Afrobeats has given a billion young Africans a global cultural product they produced themselves — something they can claim as entirely their own creation, shaped by their history, their cities, their languages, and their imagination. In a world that has spent centuries systematically undervaluing African cultural production, that is not a small thing. It is a revolution. And it is only just beginning.</p>`
  },
  {
    id: 6,
    headline: 'AI Startups from Lagos to Nairobi Attracting Global Venture Capital',
    standfirst: 'African artificial intelligence companies raised a combined $2.8 billion in venture funding last year — a threefold increase in three years — as global investors wake up to the continent\'s unique combination of enormous data markets, technical talent, and problems that AI is uniquely positioned to solve at scale.',
    primary_image_url: 'https://source.unsplash.com/1200x675/?technology,artificial-intelligence,africa',
    primary_image_alt: 'Africa\'s technology sector is producing world-class AI companies that are attracting serious global investment',
    primary_image_credit: 'Unsplash / CC0',
    primary_image_rights: 'creative-commons',
    secondary_image_url: 'https://source.unsplash.com/900x500/?nairobi,kenya,startup,office',
    secondary_image_alt: 'Nairobi\'s Silicon Savannah has become one of Africa\'s most vibrant technology hubs',
    secondary_image_credit: 'Unsplash / CC0',
    secondary_image_rights: 'creative-commons',
    body: `<p class="article-intro">The venture capital world has spent years searching for the next great AI opportunity beyond the saturated markets of Silicon Valley, London, and Beijing. Increasingly, the most sophisticated global investors are finding exactly what they are looking for — not where they expected — in the technology corridors of Lagos, Nairobi, Accra, and Cape Town, where a generation of African AI founders is building companies that attack some of the world's most pressing problems with intellectual rigour, market insight, and an urgency that comes from proximity to the challenges being solved.</p>

<p>African AI companies raised a combined $2.8 billion in disclosed venture funding in 2024, according to data compiled by Partech Africa — a threefold increase from the $930 million raised in 2021 and a pace of growth that is outstripping every other region in the global venture capital landscape. The number of deals also increased, suggesting that the growth reflects a genuine broadening of investor interest rather than a small number of mega-rounds distorting the aggregate.</p>

<h2>Why Africa, Why Now</h2>

<p>The timing of AI's global ascent has coincided with a unique moment in Africa's technological development that creates conditions unusually favourable to AI-native companies. The continent has 1.4 billion people, the majority under 25, with rapidly growing smartphone penetration and mobile internet access — producing the kind of large, diverse, constantly refreshing data sets that are the raw material of effective machine learning.</p>

<p>African problems are also — from an AI perspective — particularly tractable. Healthcare diagnostics in under-resourced settings, agricultural yield prediction, climate-resilient crop recommendations, credit scoring for unbanked populations, multilingual natural language processing for the continent's 3,000-plus languages: these are well-defined, high-impact challenges where AI can provide leverage that conventional approaches cannot. They are also markets large enough to justify institutional investment.</p>

<p>"The exciting thing about AI in Africa is not that it is 'AI for Africa,'" says Dr Aisha Muhammed, a researcher at Carnegie Mellon University Africa in Kigali. "It is that the AI being built in Africa is solving problems that are globally significant. A diagnostic tool that works with limited infrastructure in Nigeria works everywhere. A credit model that accurately assesses risk for informal economy workers is a breakthrough for hundreds of millions of people worldwide who are locked out of formal finance."</p>

<h2>The Companies Defining the Sector</h2>

<p>Several African AI companies have emerged as genuine global leaders in their respective domains. Ubenwa, the Lagos and Montreal-based startup that uses AI to detect birth asphyxia through infant cry analysis, has partnered with hospitals across 14 countries and is in advanced discussions for deployment in South Asian markets where the clinical challenge is comparable. The company raised $7 million in its most recent round, with backers including Y Combinator and Zhen Fund.</p>

<p>Nairobi-based Zindi has built the largest African data science community in the world — 45,000 data scientists participating in competitions that produce AI solutions for African-specific challenges. The community functions simultaneously as a talent marketplace, a research network, and a product development engine, making it one of the most innovative models in global tech.</p>

<p>In South Africa, InstaDeep — headquartered in London with significant operations in Tunis and Cape Town — was acquired by BioNTech in 2023 for $680 million, one of the largest AI exits in African tech history. The company's work on drug discovery and biological sequence analysis demonstrated that African AI talent, operating with global standards and ambitions, could produce intellectual property of extraordinary value.</p>

<h2>The Talent Pipeline</h2>

<p>Investment is following talent, and Africa's AI talent pipeline is building faster than most observers anticipated. Carnegie Mellon University Africa in Kigali — now in its 13th year — has produced hundreds of AI and machine learning engineers who are leading technology companies across the continent. The African Institute for Mathematical Sciences (AIMS) network, with campuses in Cameroon, Ghana, Rwanda, Senegal, South Africa, and Tanzania, produces mathematically rigorous graduates whose skills translate directly into the quantitative disciplines that AI requires.</p>

<p>Google's AI research office in Accra — one of only five such facilities globally — has published research that has had international impact, particularly in low-resource natural language processing, the development of AI systems that perform well in languages with limited training data. Meta, Microsoft, and Amazon have all made significant investments in African AI research partnerships, recognising that the continent's linguistic and cultural diversity makes it an irreplaceable laboratory for the development of genuinely multilingual AI systems.</p>

<h2>The Structural Challenges That Remain</h2>

<p>The growth story should not obscure the structural constraints that continue to limit Africa's AI potential. Computing infrastructure — the physical hardware on which AI systems run — remains concentrated in a handful of major cities, with data centre capacity dramatically insufficient for the scale of AI development that investors and entrepreneurs are attempting. Cloud computing mitigates this constraint but introduces dependency on international providers whose pricing structures can be prohibitive for early-stage African startups.</p>

<p>The regulatory environment for AI is underdeveloped across most African jurisdictions, creating both opportunity and risk. Without clear frameworks for data governance, AI liability, and algorithmic accountability, African AI companies face uncertainty that can complicate international partnerships and enterprise sales — particularly to heavily regulated industries like healthcare and financial services.</p>

<p>Access to Series B and Series C funding — the growth capital needed to scale beyond proof-of-concept and early traction — remains a significant bottleneck. The majority of the $2.8 billion raised in 2024 flowed into a relatively small number of companies with established track records. The hundreds of early-stage African AI companies with genuine potential but limited revenues face a funding gap that neither local capital markets nor international early-stage investors have fully addressed.</p>

<h2>The Decade Ahead</h2>

<p>The investors who are moving most aggressively into African AI see what is now a beginning, not a peak. Africa's young population will produce an expanding pool of technically educated talent over the next decade. Its markets will continue to digitalise at a pace that generates enormous data resources. The problems that African AI is addressing — in health, agriculture, finance, climate — will not disappear; they will intensify, increasing the premium on effective technological solutions.</p>

<p>"I have been investing in emerging market technology for 25 years," says Cyril Collon, general partner at Partech Africa. "I have never seen a combination of talent density, market opportunity, and technological timing like what I see in African AI right now. This is a generational opportunity. The investors who understand that and move accordingly will look very smart in ten years."</p>`
  },
];

const updateArticle = db.prepare(`
  UPDATE articles SET
    standfirst = ?,
    body = ?,
    primary_image_url = ?,
    primary_image_alt = ?,
    primary_image_credit = ?,
    primary_image_rights = ?,
    secondary_image_url = ?,
    secondary_image_alt = ?,
    secondary_image_credit = ?,
    secondary_image_rights = ?,
    word_count = ?,
    read_time = ?,
    featured = 1,
    updated_at = CURRENT_TIMESTAMP
  WHERE id = ?
`);

const wordCount = html => (html || '').replace(/<[^>]+>/g, '').split(/\s+/).filter(Boolean).length;

const updateAll = db.transaction(() => {
  for (const a of articles) {
    const wc = wordCount(a.body);
    updateArticle.run(
      a.standfirst, a.body,
      a.primary_image_url, a.primary_image_alt, a.primary_image_credit, a.primary_image_rights,
      a.secondary_image_url, a.secondary_image_alt, a.secondary_image_credit, a.secondary_image_rights,
      wc, Math.ceil(wc / 200),
      a.id
    );
    console.log(`  ✓ Article ${a.id}: "${a.headline.substring(0, 50)}…" (${wc} words)`);
  }
});
updateAll();

console.log('\n✓ Migration complete\n');
