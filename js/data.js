/* Monopoly — static game data (board, cards, groups, tokens) */
(function (root) {
  'use strict';

  const BOARD_SIZE = 40;
  const START_CASH = 1500;
  const GO_SALARY = 200;
  const JAIL_INDEX = 10;
  const JAIL_FINE = 50;
  const JAIL_MAX_TURNS = 3;
  const MAX_HABITATS = 5; // 1-4 houses, 5 = hotel
  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 12;

  const PLAYER_COLORS = [
    '#ffd166', '#5ad8ff', '#ff7d6b', '#58e3a8',
    '#a58bff', '#ff84c2', '#ffae4a', '#b8ee5b',
    '#6b9bff', '#ff5f6d', '#3fd6c8', '#d7c4ff'
  ];

  const TOKENS = [
    { icon: '🎩', name: 'Top Hat' },
    { icon: '🚗', name: 'Race Car' },
    { icon: '🐕', name: 'Scottie Dog' },
    { icon: '🚢', name: 'Ocean Liner' },
    { icon: '👢', name: 'Boot' },
    { icon: '🐈', name: 'Cat' },
    { icon: '🛴', name: 'Scooter' },
    { icon: '🚲', name: 'Bicycle' },
    { icon: '🏍️', name: 'Motorcycle' },
    { icon: '✈️', name: 'Airplane' },
    { icon: '⛵', name: 'Sailboat' },
    { icon: '🚂', name: 'Locomotive' },
    { icon: '🐎', name: 'Horse' },
    { icon: '🎸', name: 'Guitar' },
    { icon: '💼', name: 'Briefcase' },
    { icon: '⚓', name: 'Anchor' }
  ];

  /* Keys stay short so the engine and CSS keep working; names & colours are the classic property groups. */
  const GROUPS = {
    copper: { id: 'copper', name: 'Brown', color: '#95583f', ink: '#fff7ef', houseCost: 50 },
    ice: { id: 'ice', name: 'Light Blue', color: '#7ec8e3', ink: '#062330', houseCost: 50 },
    rose: { id: 'rose', name: 'Pink', color: '#d63a8e', ink: '#fff0f8', houseCost: 100 },
    amber: { id: 'amber', name: 'Orange', color: '#f08a24', ink: '#2c1500', houseCost: 100 },
    red: { id: 'red', name: 'Red', color: '#e03a3a', ink: '#fff3f3', houseCost: 150 },
    gold: { id: 'gold', name: 'Yellow', color: '#f2cf2e', ink: '#2e2200', houseCost: 150 },
    mint: { id: 'mint', name: 'Green', color: '#2f9e57', ink: '#f0fff5', houseCost: 200 },
    violet: { id: 'violet', name: 'Dark Blue', color: '#1f5fb4', ink: '#f2f7ff', houseCost: 200 }
  };

  const GROUP_ORDER = ['copper', 'ice', 'rose', 'amber', 'red', 'gold', 'mint', 'violet'];

  const SPECIAL_GROUPS = {
    transport: { id: 'transport', name: 'Railroads', color: '#2f333a', ink: '#ffffff' },
    utility: { id: 'utility', name: 'Utilities', color: '#41616b', ink: '#ffffff' }
  };

  function property(id, name, short, group, price, rent) {
    return {
      id, type: 'property', name, short, group, price, rent,
      houseCost: GROUPS[group].houseCost,
      mortgage: Math.floor(price / 2)
    };
  }

  function transport(id, name, short, icon) {
    return {
      id, type: 'transport', name, short, icon, group: 'transport',
      price: 200, mortgage: 100,
      desc: 'Rent is $25 / $50 / $100 / $200 depending on how many Railroads the owner controls.'
    };
  }

  function utility(id, name, short, icon) {
    return {
      id, type: 'utility', name, short, icon, group: 'utility',
      price: 150, mortgage: 75,
      desc: 'Rent is 4× the dice roll, or 10× if the owner controls both Utilities.'
    };
  }

  const BOARD = [
    { id: 0, type: 'go', name: 'GO', short: 'GO', icon: '➤', desc: 'Collect $200 salary as you pass. Land here and collect $200.' },
    property(1, 'Mediterranean Avenue', 'Mediterranean', 'copper', 60, [2, 10, 30, 90, 160, 250]),
    { id: 2, type: 'chest', name: 'Community Chest', short: 'Community Chest', icon: '🎁', desc: 'Draw a Community Chest card.' },
    property(3, 'Baltic Avenue', 'Baltic Ave', 'copper', 60, [4, 20, 60, 180, 320, 450]),
    { id: 4, type: 'tax', name: 'Income Tax', short: 'Income Tax', icon: '🧾', amount: 200, desc: 'Pay $200 to the Bank.' },
    transport(5, 'Reading Railroad', 'Reading RR', '🚂'),
    property(6, 'Oriental Avenue', 'Oriental Ave', 'ice', 100, [6, 30, 90, 270, 400, 550]),
    { id: 7, type: 'chance', name: 'Chance', short: 'Chance', icon: '❓', desc: 'Draw a Chance card.' },
    property(8, 'Vermont Avenue', 'Vermont Ave', 'ice', 100, [6, 30, 90, 270, 400, 550]),
    property(9, 'Connecticut Avenue', 'Connecticut', 'ice', 120, [8, 40, 100, 300, 450, 600]),
    { id: 10, type: 'jail', name: 'Jail', short: 'Jail', icon: '🔒', desc: 'Just visiting — unless you were sent here.' },
    property(11, 'St. Charles Place', 'St. Charles Pl', 'rose', 140, [10, 50, 150, 450, 625, 750]),
    utility(12, 'Electric Company', 'Electric Co.', '💡'),
    property(13, 'States Avenue', 'States Ave', 'rose', 140, [10, 50, 150, 450, 625, 750]),
    property(14, 'Virginia Avenue', 'Virginia Ave', 'rose', 160, [12, 60, 180, 500, 700, 900]),
    transport(15, 'Pennsylvania Railroad', 'Pennsylvania RR', '🚆'),
    property(16, 'St. James Place', 'St. James Pl', 'amber', 180, [14, 70, 200, 550, 750, 950]),
    { id: 17, type: 'chest', name: 'Community Chest', short: 'Community Chest', icon: '🎁', desc: 'Draw a Community Chest card.' },
    property(18, 'Tennessee Avenue', 'Tennessee Ave', 'amber', 180, [14, 70, 200, 550, 750, 950]),
    property(19, 'New York Avenue', 'New York Ave', 'amber', 200, [16, 80, 220, 600, 800, 1000]),
    { id: 20, type: 'parking', name: 'Free Parking', short: 'Free Parking', icon: '🅿️', desc: 'Take a breather. Nothing happens here.' },
    property(21, 'Kentucky Avenue', 'Kentucky Ave', 'red', 220, [18, 90, 250, 700, 875, 1050]),
    { id: 22, type: 'chance', name: 'Chance', short: 'Chance', icon: '❓', desc: 'Draw a Chance card.' },
    property(23, 'Indiana Avenue', 'Indiana Ave', 'red', 220, [18, 90, 250, 700, 875, 1050]),
    property(24, 'Illinois Avenue', 'Illinois Ave', 'red', 240, [20, 100, 300, 750, 925, 1100]),
    transport(25, 'B. & O. Railroad', 'B&O RR', '🚃'),
    property(26, 'Atlantic Avenue', 'Atlantic Ave', 'gold', 260, [22, 110, 330, 800, 975, 1150]),
    property(27, 'Ventnor Avenue', 'Ventnor Ave', 'gold', 260, [22, 110, 330, 800, 975, 1150]),
    utility(28, 'Water Works', 'Water Works', '🚰'),
    property(29, 'Marvin Gardens', 'Marvin Gardens', 'gold', 280, [24, 120, 360, 850, 1025, 1200]),
    { id: 30, type: 'gotojail', name: 'Go to Jail', short: 'Go to Jail', icon: '🚨', desc: 'Go directly to Jail. Do not pass GO. Do not collect $200.' },
    property(31, 'Pacific Avenue', 'Pacific Ave', 'mint', 300, [26, 130, 390, 900, 1100, 1275]),
    property(32, 'North Carolina Avenue', 'N. Carolina', 'mint', 300, [26, 130, 390, 900, 1100, 1275]),
    { id: 33, type: 'chest', name: 'Community Chest', short: 'Community Chest', icon: '🎁', desc: 'Draw a Community Chest card.' },
    property(34, 'Pennsylvania Avenue', 'Pennsylvania', 'mint', 320, [28, 150, 450, 1000, 1200, 1400]),
    transport(35, 'Short Line Railroad', 'Short Line', '🚊'),
    { id: 36, type: 'chance', name: 'Chance', short: 'Chance', icon: '❓', desc: 'Draw a Chance card.' },
    property(37, 'Park Place', 'Park Place', 'violet', 350, [35, 175, 500, 1100, 1300, 1500]),
    { id: 38, type: 'tax', name: 'Luxury Tax', short: 'Luxury Tax', icon: '💎', amount: 100, desc: 'Pay $100 to the Bank.' },
    property(39, 'Boardwalk', 'Boardwalk', 'violet', 400, [50, 200, 600, 1400, 1700, 2000])
  ];

  const CARD_BACKS = {
    chance: { name: 'Chance', icon: '❓', kicker: 'Take a chance — fate deals the cards', color: '#f08a24' },
    chest: { name: 'Community Chest', icon: '🎁', kicker: 'The neighborhood pays dividends', color: '#2f7fc4' }
  };

  const CHANCE_CARDS = [
    { id: 'ch_go', deck: 'chance', title: 'Advance to GO', icon: '🏁', text: 'Advance to GO and collect $200.', effect: { type: 'advanceTo', space: 0 } },
    { id: 'ch_boardwalk', deck: 'chance', title: 'Advance to Boardwalk', icon: '🌇', text: 'Advance to Boardwalk.', effect: { type: 'advanceTo', space: 39 } },
    { id: 'ch_railroad', deck: 'chance', title: 'Take a Trip to Reading Railroad', icon: '🚂', text: 'Advance to Reading Railroad. If it is unowned, you may buy it from the Bank.', effect: { type: 'advanceTo', space: 5 } },
    { id: 'ch_electric', deck: 'chance', title: 'Advance to Electric Company', icon: '💡', text: 'Advance to Electric Company. If it is unowned, you may buy it from the Bank.', effect: { type: 'advanceTo', space: 12 } },
    { id: 'ch_water', deck: 'chance', title: 'Advance to Water Works', icon: '🚰', text: 'Advance to Water Works. If it is unowned, you may buy it from the Bank.', effect: { type: 'advanceTo', space: 28 } },
    { id: 'ch_jail', deck: 'chance', title: 'Go Directly to Jail', icon: '🚨', text: 'Go directly to Jail. Do not pass GO. Do not collect $200.', effect: { type: 'gotoJail' } },
    { id: 'ch_repairs', deck: 'chance', title: 'General Repairs', icon: '🔧', text: 'Make general repairs to your properties: pay $15 for each house and $60 for each hotel.', effect: { type: 'repair', perHouse: 15, perHotel: 60 } },
    { id: 'ch_street', deck: 'chance', title: 'Street Repairs', icon: '🚧', text: 'Your streets need resurfacing: pay $25 for each house and $100 for each hotel.', effect: { type: 'repair', perHouse: 25, perHotel: 100 } },
    { id: 'ch_dividend', deck: 'chance', title: 'Bank Dividend', icon: '💵', text: 'Collect $50 from the Bank.', effect: { type: 'collect', amount: 50 } },
    { id: 'ch_stock', deck: 'chance', title: 'Stock Sale Profit', icon: '📈', text: 'Your shares pay off. Collect $100.', effect: { type: 'collect', amount: 100 } },
    { id: 'ch_loan', deck: 'chance', title: 'Building Loan Matures', icon: '🏦', text: 'Your building loan matures. Collect $150.', effect: { type: 'collect', amount: 150 } },
    { id: 'ch_contest', deck: 'chance', title: 'Second Prize, Business Plan Contest', icon: '🏆', text: 'Your pitch wins second prize. Collect $80.', effect: { type: 'collect', amount: 80 } },
    { id: 'ch_auction', deck: 'chance', title: 'Art Auction Windfall', icon: '🖼️', text: 'A collector overpays for your painting. Collect $120.', effect: { type: 'collect', amount: 120 } },
    { id: 'ch_freedom', deck: 'chance', title: 'Get Out of Jail Free', icon: '🎟️', text: 'Keep this card until you need it, then use it to get out of Jail free.', effect: { type: 'getOutFree' } },
    { id: 'ch_fine', deck: 'chance', title: 'Speeding Fine', icon: '💸', text: 'Pay a $100 fine to the Bank.', effect: { type: 'pay', amount: 100 } },
    { id: 'ch_back3', deck: 'chance', title: 'Go Back 3 Spaces', icon: '↩️', text: 'Go back 3 spaces.', effect: { type: 'moveBack', steps: 3 } }
  ];

  const CHEST_CARDS = [
    { id: 'cc_bank_error', deck: 'chest', title: 'Bank Error in Your Favor', icon: '🏦', text: 'Collect $200 from the Bank.', effect: { type: 'collect', amount: 200 } },
    { id: 'cc_inherit', deck: 'chest', title: 'Inheritance', icon: '📜', text: 'You inherit $100.', effect: { type: 'collect', amount: 100 } },
    { id: 'cc_dividend', deck: 'chest', title: 'Dividend on Shares', icon: '📈', text: 'Collect $25 in dividends.', effect: { type: 'collect', amount: 25 } },
    { id: 'cc_stock_sale', deck: 'chest', title: 'Sale of Stock', icon: '💹', text: 'You sell your stock at a profit. Collect $150.', effect: { type: 'collect', amount: 150 } },
    { id: 'cc_property_dividend', deck: 'chest', title: 'Property Dividend', icon: '🏘️', text: 'Collect $20 for every house and $80 for every hotel you own.', effect: { type: 'collectBuildings', perHouse: 20, perHotel: 80 } },
    { id: 'cc_freedom', deck: 'chest', title: 'Get Out of Jail Free', icon: '🎟️', text: 'Keep this card until you need it, then use it to get out of Jail free.', effect: { type: 'getOutFree' } },
    { id: 'cc_insurance', deck: 'chest', title: 'Insurance Matures', icon: '🛡️', text: 'Your life insurance matures. Collect $75.', effect: { type: 'collect', amount: 75 } },
    { id: 'cc_doctor', deck: 'chest', title: "Doctor's Fee", icon: '🩺', text: 'Pay $50 for a check-up.', effect: { type: 'pay', amount: 50 } },
    { id: 'cc_school', deck: 'chest', title: 'School Fees', icon: '🎓', text: 'Pay $100 in tuition fees.', effect: { type: 'pay', amount: 100 } },
    { id: 'cc_go', deck: 'chest', title: 'Advance to GO', icon: '🏁', text: 'Advance to GO and collect $200.', effect: { type: 'advanceTo', space: 0 } },
    { id: 'cc_parking', deck: 'chest', title: 'Rest at Free Parking', icon: '🅿️', text: 'Advance to Free Parking. Take a break.', effect: { type: 'advanceTo', space: 20 } },
    { id: 'cc_jail', deck: 'chest', title: 'Go Directly to Jail', icon: '🚨', text: 'Go directly to Jail. Do not pass GO. Do not collect $200.', effect: { type: 'gotoJail' } },
    { id: 'cc_renovation', deck: 'chest', title: 'Repairs and Renovations', icon: '🏗️', text: 'Pay $50 for each house and $150 for each hotel you own.', effect: { type: 'repair', perHouse: 50, perHotel: 150 } },
    { id: 'cc_storm', deck: 'chest', title: 'Storm Damage', icon: '⛈️', text: 'Pay $30 for each house and $100 for each hotel you own.', effect: { type: 'repair', perHouse: 30, perHotel: 100 } },
    { id: 'cc_refund', deck: 'chest', title: 'Income Tax Refund', icon: '💵', text: 'Collect a $60 tax refund.', effect: { type: 'collect', amount: 60 } },
    { id: 'cc_consulting', deck: 'chest', title: 'Consultancy Fee', icon: '💼', text: 'You earn $120 as a business consultant.', effect: { type: 'collect', amount: 120 } }
  ];

  const ALL_CARDS = {};
  CHANCE_CARDS.concat(CHEST_CARDS).forEach(function (card) { ALL_CARDS[card.id] = card; });

  const DECK_NAMES = { chance: 'Chance', chest: 'Community Chest' };

  const MODES = [
    { id: 'rounds:10', type: 'rounds', rounds: 10, name: 'Quick Deal', tag: '10 rounds', desc: 'A fast property dash — the richest tycoon wins.' },
    { id: 'rounds:20', type: 'rounds', rounds: 20, name: 'Standard', tag: '20 rounds', desc: 'The balanced game-night format.' },
    { id: 'rounds:40', type: 'rounds', rounds: 40, name: 'Marathon', tag: '40 rounds', desc: 'A long, strategic empire-building game.' },
    { id: 'classic', type: 'classic', rounds: null, name: 'Classic', tag: 'No limit', desc: 'Play until one tycoon is left standing.' }
  ];

  function getSpace(id) { return BOARD[id] || null; }
  function getCard(id) { return ALL_CARDS[id] || null; }
  function getSpaceTypeLabel(space) {
    switch (space.type) {
      case 'go': return 'Corner';
      case 'jail': return 'Corner';
      case 'parking': return 'Corner';
      case 'gotojail': return 'Corner';
      case 'property': return GROUPS[space.group].name;
      case 'transport': return SPECIAL_GROUPS.transport.name;
      case 'utility': return SPECIAL_GROUPS.utility.name;
      case 'chance': return 'Chance';
      case 'chest': return 'Community Chest';
      case 'tax': return 'Tax';
      default: return '';
    }
  }
  function groupSpaces(groupId) {
    return BOARD.filter(function (s) { return s.group === groupId; }).map(function (s) { return s.id; });
  }
  function isPropertySpace(space) {
    return space && (space.type === 'property' || space.type === 'transport' || space.type === 'utility');
  }
  function modeById(id) {
    return MODES.find(function (m) { return m.id === id; }) || MODES[3];
  }

  const api = {
    BOARD_SIZE, START_CASH, GO_SALARY, JAIL_INDEX, JAIL_FINE, JAIL_MAX_TURNS, MAX_HABITATS,
    MIN_PLAYERS, MAX_PLAYERS, PLAYER_COLORS, TOKENS, GROUPS, GROUP_ORDER, SPECIAL_GROUPS,
    BOARD, CARD_BACKS, CHANCE_CARDS, CHEST_CARDS, ALL_CARDS, DECK_NAMES, MODES,
    getSpace, getCard, getSpaceTypeLabel, groupSpaces, isPropertySpace, modeById
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MonopolyData = api;
})(typeof window !== 'undefined' ? window : globalThis);
