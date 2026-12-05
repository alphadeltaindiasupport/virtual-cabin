// City names for major airports. SimBrief gives the airport's name ("BLAGNAC", "PIERRE ELLIOTT
// TRUDEAU INTL"), which is not what passengers say ("Toulouse", "Montreal"). Unlisted airports
// fall back to the airport name.
export const CITIES = {
  // Europe
  EGLL: 'London', EGKK: 'London', EGSS: 'London', EGGW: 'London', EGLC: 'London', EGCC: 'Manchester', EGBB: 'Birmingham', EGPH: 'Edinburgh', EGPF: 'Glasgow',
  EGGD: 'Bristol', EGNT: 'Newcastle', EGAA: 'Belfast', EGNX: 'East Midlands', EGGP: 'Liverpool', EGPD: 'Aberdeen', EGJJ: 'Jersey',
  EIDW: 'Dublin', EINN: 'Shannon', EICK: 'Cork',
  LFPG: 'Paris', LFPO: 'Paris', LFBO: 'Toulouse', LFMN: 'Nice', LFLL: 'Lyon', LFML: 'Marseille', LFBD: 'Bordeaux', LFRS: 'Nantes', LFSB: 'Basel', LFQQ: 'Lille', LFST: 'Strasbourg', LFMP: 'Perpignan', LFKJ: 'Ajaccio',
  EDDF: 'Frankfurt', EDDM: 'Munich', EDDB: 'Berlin', EDDH: 'Hamburg', EDDL: 'Düsseldorf', EDDK: 'Cologne', EDDS: 'Stuttgart', EDDN: 'Nuremberg', EDDV: 'Hanover', EDDP: 'Leipzig', EDDW: 'Bremen', EDDC: 'Dresden',
  EHAM: 'Amsterdam', EHRD: 'Rotterdam', EHEH: 'Eindhoven', EBBR: 'Brussels', EBCI: 'Charleroi', ELLX: 'Luxembourg',
  LSZH: 'Zurich', LSGG: 'Geneva', LOWW: 'Vienna', LOWS: 'Salzburg', LOWI: 'Innsbruck',
  LEMD: 'Madrid', LEBL: 'Barcelona', LEPA: 'Palma', LEMG: 'Málaga', LEAL: 'Alicante', LEVC: 'Valencia', LEZL: 'Seville', LEBB: 'Bilbao', LEIB: 'Ibiza', GCLP: 'Gran Canaria', GCTS: 'Tenerife', GCXO: 'Tenerife', GCRR: 'Lanzarote', GCFV: 'Fuerteventura',
  LPPT: 'Lisbon', LPPR: 'Porto', LPFR: 'Faro', LPMA: 'Madeira',
  LIRF: 'Rome', LIRA: 'Rome', LIMC: 'Milan', LIML: 'Milan', LIME: 'Bergamo', LIPZ: 'Venice', LIRN: 'Naples', LICC: 'Catania', LICJ: 'Palermo', LIPE: 'Bologna', LIRQ: 'Florence', LIRP: 'Pisa', LIMF: 'Turin', LIEO: 'Olbia', LIBD: 'Bari',
  EKCH: 'Copenhagen', ENGM: 'Oslo', ENBR: 'Bergen', ESSA: 'Stockholm', ESGG: 'Gothenburg', EFHK: 'Helsinki', BIKF: 'Reykjavík',
  EPWA: 'Warsaw', EPKK: 'Kraków', EPGD: 'Gdańsk', LKPR: 'Prague', LHBP: 'Budapest', LROP: 'Bucharest', LZIB: 'Bratislava', LJLJ: 'Ljubljana',
  LDZA: 'Zagreb', LDSP: 'Split', LDDU: 'Dubrovnik', LYBE: 'Belgrade', LBSF: 'Sofia', LWSK: 'Skopje', LATI: 'Tirana', LQSA: 'Sarajevo',
  LGAV: 'Athens', LGTS: 'Thessaloniki', LGIR: 'Heraklion', LGRP: 'Rhodes', LGKR: 'Corfu', LGSR: 'Santorini', LGMK: 'Mykonos', LCLK: 'Larnaca', LCPH: 'Paphos', LMML: 'Malta',
  LTFM: 'Istanbul', LTBA: 'Istanbul', LTFJ: 'Istanbul', LTAI: 'Antalya', LTAC: 'Ankara', LTBJ: 'Izmir', LTFE: 'Bodrum', LTBS: 'Dalaman',
  EVRA: 'Riga', EYVI: 'Vilnius', EETN: 'Tallinn', UKBB: 'Kyiv', UGTB: 'Tbilisi', UBBB: 'Baku', UDYZ: 'Yerevan',
  UUEE: 'Moscow', UUDD: 'Moscow', UUWW: 'Moscow', ULLI: 'St Petersburg',
  // Middle East & Africa
  OMDB: 'Dubai', OMDW: 'Dubai', OMAA: 'Abu Dhabi', OMSJ: 'Sharjah', OTHH: 'Doha', OBBI: 'Bahrain', OKKK: 'Kuwait City', OOMS: 'Muscat',
  OERK: 'Riyadh', OEJN: 'Jeddah', OEDF: 'Dammam', OEMA: 'Medina', OJAI: 'Amman', OLBA: 'Beirut', LLBG: 'Tel Aviv', OIIE: 'Tehran',
  HECA: 'Cairo', HEGN: 'Hurghada', HESH: 'Sharm el-Sheikh', GMMN: 'Casablanca', GMMX: 'Marrakesh', GMAD: 'Agadir', DTTA: 'Tunis', DAAG: 'Algiers',
  FAOR: 'Johannesburg', FACT: 'Cape Town', FALE: 'Durban', HKJK: 'Nairobi', HTDA: 'Dar es Salaam', HTKJ: 'Kilimanjaro', HAAB: 'Addis Ababa',
  DNMM: 'Lagos', DNAA: 'Abuja', DGAA: 'Accra', GOBD: 'Dakar', FIMP: 'Mauritius', FMEE: 'Réunion', FSIA: 'Mahé', HRYR: 'Kigali', HUEN: 'Entebbe', FNLU: 'Luanda', GVAC: 'Sal',
  // Asia & Pacific
  VIDP: 'Delhi', VABB: 'Mumbai', VOBL: 'Bengaluru', VOMM: 'Chennai', VOHS: 'Hyderabad', VECC: 'Kolkata', VOCI: 'Kochi', VAAH: 'Ahmedabad', VOGO: 'Goa', VOGA: 'Goa', VOTV: 'Thiruvananthapuram', VIJP: 'Jaipur', VILK: 'Lucknow', VAPO: 'Pune',
  OPKC: 'Karachi', OPLA: 'Lahore', OPIS: 'Islamabad', VCBI: 'Colombo', VNKT: 'Kathmandu', VGHS: 'Dhaka', VRMM: 'Malé',
  VTBS: 'Bangkok', VTBD: 'Bangkok', VTSP: 'Phuket', VTCC: 'Chiang Mai', WSSS: 'Singapore', WMKK: 'Kuala Lumpur', WMKP: 'Penang', WIII: 'Jakarta', WADD: 'Bali',
  RPLL: 'Manila', RPVM: 'Cebu', VVNB: 'Hanoi', VVTS: 'Ho Chi Minh City', VVDN: 'Da Nang', VDPP: 'Phnom Penh', VYYY: 'Yangon',
  VHHH: 'Hong Kong', VMMC: 'Macau', RCTP: 'Taipei', RCSS: 'Taipei', ZBAA: 'Beijing', ZBAD: 'Beijing', ZSPD: 'Shanghai', ZSSS: 'Shanghai', ZGGG: 'Guangzhou', ZGSZ: 'Shenzhen',
  ZUUU: 'Chengdu', ZUTF: 'Chengdu', ZLXY: 'Xi\'an', ZPPP: 'Kunming', ZSHC: 'Hangzhou', ZUCK: 'Chongqing', ZHHH: 'Wuhan', ZSAM: 'Xiamen',
  RJTT: 'Tokyo', RJAA: 'Tokyo', RJBB: 'Osaka', RJOO: 'Osaka', RJCC: 'Sapporo', RJFF: 'Fukuoka', RJGG: 'Nagoya', ROAH: 'Okinawa',
  RKSI: 'Seoul', RKSS: 'Seoul', RKPK: 'Busan', RKPC: 'Jeju',
  YSSY: 'Sydney', YMML: 'Melbourne', YBBN: 'Brisbane', YPPH: 'Perth', YPAD: 'Adelaide', YBCG: 'Gold Coast', YBCS: 'Cairns', YSCB: 'Canberra', YMHB: 'Hobart', YPDN: 'Darwin',
  NZAA: 'Auckland', NZWN: 'Wellington', NZCH: 'Christchurch', NZQN: 'Queenstown', NFFN: 'Nadi', NTAA: 'Papeete',
  // Americas
  KJFK: 'New York', KLGA: 'New York', KEWR: 'Newark', KBOS: 'Boston', KPHL: 'Philadelphia', KIAD: 'Washington', KDCA: 'Washington', KBWI: 'Baltimore',
  KATL: 'Atlanta', KMIA: 'Miami', KFLL: 'Fort Lauderdale', KMCO: 'Orlando', KTPA: 'Tampa', KCLT: 'Charlotte', KRDU: 'Raleigh', KBNA: 'Nashville', KMSY: 'New Orleans',
  KORD: 'Chicago', KMDW: 'Chicago', KDTW: 'Detroit', KMSP: 'Minneapolis', KSTL: 'St. Louis', KCLE: 'Cleveland', KPIT: 'Pittsburgh', KCVG: 'Cincinnati', KIND: 'Indianapolis', KMCI: 'Kansas City', KCMH: 'Columbus', KMKE: 'Milwaukee',
  KDFW: 'Dallas', KDAL: 'Dallas', KIAH: 'Houston', KHOU: 'Houston', KAUS: 'Austin', KSAT: 'San Antonio', KDEN: 'Denver', KPHX: 'Phoenix', KLAS: 'Las Vegas', KSLC: 'Salt Lake City', KABQ: 'Albuquerque',
  KLAX: 'Los Angeles', KBUR: 'Burbank', KSNA: 'Orange County', KSAN: 'San Diego', KSFO: 'San Francisco', KOAK: 'Oakland', KSJC: 'San José', KSMF: 'Sacramento', KSEA: 'Seattle', KPDX: 'Portland',
  PHNL: 'Honolulu', PHOG: 'Maui', PHKO: 'Kona', PANC: 'Anchorage',
  CYYZ: 'Toronto', CYTZ: 'Toronto', CYUL: 'Montreal', CYVR: 'Vancouver', CYYC: 'Calgary', CYEG: 'Edmonton', CYOW: 'Ottawa', CYWG: 'Winnipeg', CYHZ: 'Halifax', CYQB: 'Quebec City', CYYJ: 'Victoria', CYYT: 'St. John\'s',
  MMMX: 'Mexico City', MMUN: 'Cancún', MMGL: 'Guadalajara', MMMY: 'Monterrey', MMPR: 'Puerto Vallarta', MMSD: 'Los Cabos',
  MKJP: 'Kingston', MKJS: 'Montego Bay', MUHA: 'Havana', MDPC: 'Punta Cana', MDSD: 'Santo Domingo', TJSJ: 'San Juan', MYNN: 'Nassau', TNCA: 'Aruba', TNCC: 'Curaçao', TBPB: 'Barbados', TFFR: 'Guadeloupe', TFFF: 'Martinique', MWCR: 'Grand Cayman',
  MROC: 'San José', MPTO: 'Panama City', MGGT: 'Guatemala City', MSLP: 'San Salvador',
  SBGR: 'São Paulo', SBSP: 'São Paulo', SBGL: 'Rio de Janeiro', SBRJ: 'Rio de Janeiro', SBBR: 'Brasília', SBCF: 'Belo Horizonte', SBSV: 'Salvador', SBRF: 'Recife', SBPA: 'Porto Alegre', SBFZ: 'Fortaleza',
  SAEZ: 'Buenos Aires', SABE: 'Buenos Aires', SCEL: 'Santiago', SKBO: 'Bogotá', SKRG: 'Medellín', SKCG: 'Cartagena', SPJC: 'Lima', SEQM: 'Quito', SEGU: 'Guayaquil', SUMU: 'Montevideo', SVMI: 'Caracas',
};

export const cityOf = (icao) => CITIES[String(icao || '').toUpperCase()] || null;
