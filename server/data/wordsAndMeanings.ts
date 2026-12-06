import fs from 'node:fs';
import path from 'node:path';
import { validateAndParseCsvImport } from '../../shared/csvParser.js';
import type { MeaningRecord, WordRecord } from '../../shared/types.js';

export const CORE_WORDS: WordRecord[] = [
  {
    word_id: 'W001',
    word: 'बल',
    transliteration: 'bala',
    grammar_note: 'm. (बलः) / n. (बलम्)',
    summary_en:
      'Polysemous noun spanning physical strength, military force, Balabhadra, crow, stoutness, and security team.',
  },
  {
    word_id: 'W002',
    word: 'गुरु',
    transliteration: 'guru',
    grammar_note: 'm. (गुरुः) / adj. (गुरुः-र्वी-रु)',
    summary_en:
      'Teacher, spiritual preceptor, Bṛhaspati (planet Jupiter), father/elder, heavy/weighty, and long metrical syllable.',
  },
  {
    word_id: 'W003',
    word: 'गो',
    transliteration: 'go',
    grammar_note: 'm./f. (गौः)',
    summary_en:
      'Classical polyseme in Amarakosha (3.3.31): cow, bull, earth, ray of light, speech, eye, arrow, direction, water, heaven.',
  },
  {
    word_id: 'W004',
    word: 'कर',
    transliteration: 'kara',
    grammar_note: 'm. (करः) / n. (करम्)',
    summary_en:
      'Hand, royal tax/levy, ray of light, elephant trunk, and agentive suffix meaning maker/doer.',
  },
  {
    word_id: 'W005',
    word: 'अक्ष',
    transliteration: 'akṣa',
    grammar_note: 'm. (अक्षः) / n. (अक्षम्)',
    summary_en:
      'Gambling die, chariot axle, wheel, sense organ, coordinate axis, legal case, and the Bibhītaka (Terminalia bellirica) tree.',
  },
  {
    word_id: 'W006',
    word: 'रस',
    transliteration: 'rasa',
    grammar_note: 'm. (रसः)',
    summary_en:
      'Taste/flavour, poetic sentiment (kāvya-rasa), juice/sap, mercury (pārada), water, bodily fluid (dhātu), essence, and passion.',
  },
  {
    word_id: 'W007',
    word: 'शास्त्र',
    transliteration: 'śāstra',
    grammar_note: 'n. (शास्त्रम्) · √शास् + ष्ट्रन्',
    summary_en:
      'Authoritative treatise, scripture, systematic branch of knowledge, sacred precept, and legal/ethical code.',
  },
  {
    word_id: 'W008',
    word: 'हरि',
    transliteration: 'hari',
    grammar_note: 'm. (हरिः) / adj.',
    summary_en:
      'Viṣṇu, lion, sun, horse, monkey, Indra, and tawny/greenish-yellow colour.',
  },
  {
    word_id: 'W009',
    word: 'अर्थ',
    transliteration: 'artha',
    grammar_note: 'm. (अर्थः)',
    summary_en:
      'Word meaning, wealth/material prosperity, purpose/aim, object of sense, and legal plea/matter.',
  },
  {
    word_id: 'W010',
    word: 'धर्म',
    transliteration: 'dharma',
    grammar_note: 'm. (धर्मः)',
    summary_en:
      'Righteous duty, intrinsic nature/property, moral law, justice, religious merit, and doctrinal teaching.',
  },
  {
    word_id: 'W011',
    word: 'काल',
    transliteration: 'kāla',
    grammar_note: 'm. (कालः) / adj. (कालः-ला-लम्)',
    summary_en:
      'Time/duration, proper season/occasion, Death/Yama, dark/black colour, and iron/dark mineral.',
  },
  {
    word_id: 'W012',
    word: 'गुण',
    transliteration: 'guṇa',
    grammar_note: 'm. (गुणः)',
    summary_en:
      'Virtue/quality, bowstring, philosophical strand (sattva/rajas/tamas), rope/thread, and secondary grammatical/culinary element.',
  },
  {
    word_id: 'W013',
    word: 'फल',
    transliteration: 'phala',
    grammar_note: 'n. (फलम्)',
    summary_en:
      'Fruit of a tree, consequence/result of action, blade/point of a weapon, reward/profit, and shield.',
  },
  {
    word_id: 'W014',
    word: 'पद',
    transliteration: 'pada',
    grammar_note: 'n. (पदम्)',
    summary_en:
      'Foot/footprint/step, inflected Sanskrit word, quarter of a verse (pāda), rank/office, and abode/state.',
  },
];

export const SUPPLEMENTAL_MEANINGS: MeaningRecord[] = [
  // W007 शास्त्र — Amarakosha & Sanskrit WordNet
  {
    id: 'W007-AM001-1.6.5',
    word_id: 'W007',
    word: 'शास्त्र',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '1.6.5',
    headword: 'शास्त्रम्',
    meaning_sa: 'निदेशः ग्रन्थः उपदेशः',
    meaning_en: 'Sacred scripture; authoritative treatise or teaching',
    example_sa: 'शास्त्रं सर्वस्य लोचनम् अस्ति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%B6%E0%A4%BE%E0%A4%B8%E0%A5%8D%E0%A4%A4%E0%A5%8D%E0%A4%B0+',
    verification_status: 'verified',
  },
  {
    id: 'W007-AM002-3.3.175',
    word_id: 'W007',
    word: 'शास्त्र',
    entry_id: 'AM002',
    source_name: 'Amarakosha',
    source_ref: '3.3.175',
    headword: 'शास्त्रम्',
    meaning_sa: 'शासनात् शास्त्रम्, आज्ञा',
    meaning_en: 'Command; authoritative precept or ordinance',
    example_sa: 'राज्ञः शास्त्रं प्रजाभिः पालनीयम्।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%B6%E0%A4%BE%E0%A4%B8%E0%A5%8D%E0%A4%A4%E0%A5%8D%E0%A4%B0+',
    verification_status: 'verified',
  },
  {
    id: 'W007-WN001-6421',
    word_id: 'W007',
    word: 'शास्त्र',
    entry_id: 'WN001',
    source_name: 'Sanskrit WordNet',
    source_ref: '6421',
    headword: 'शास्त्रम्',
    meaning_sa: 'कस्यापि विषयस्य क्रमबद्धं विज्ञानं सिद्धान्तसङ्ग्रहः वा।',
    meaning_en: 'Systematic scientific discipline or branch of knowledge',
    example_sa: 'गणितशास्त्रं तार्किकं ज्ञानं ददाति।',
    source_url: 'https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=13&query=%E0%A4%B6%E0%A4%BE%E0%A4%B8%E0%A5%8D%E0%A4%A4%E0%A5%8D%E0%A4%B0%E0%A4%AE%E0%A5%8D',
    verification_status: 'verified',
  },
  {
    id: 'W007-WN002-8912',
    word_id: 'W007',
    word: 'शास्त्र',
    entry_id: 'WN002',
    source_name: 'Sanskrit WordNet',
    source_ref: '8912',
    headword: 'शास्त्रम्',
    meaning_sa: 'धर्माधर्मादिनिरूपकः विधिग्रन्थः।',
    meaning_en: 'Code of law; jurisprudence or ethical manual',
    example_sa: 'न्यायाधीशाः धर्मशास्त्रम् अनुसरन्ति।',
    source_url: 'https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=13&query=%E0%A4%B6%E0%A4%BE%E0%A4%B8%E0%A5%8D%E0%A4%A4%E0%A5%8D%E0%A4%B0%E0%A4%AE%E0%A5%8D',
    verification_status: 'verified',
  },
  // W008 हरि
  {
    id: 'W008-AM001-1.1.18',
    word_id: 'W008',
    word: 'हरि',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '1.1.18',
    headword: 'हरिः',
    meaning_sa: 'विष्णुः नारायणः',
    meaning_en: 'Lord Viṣṇu (the Preserver)',
    example_sa: 'भक्ताः मन्दिरे हरिं पूजयन्ति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%B9%E0%A4%B0%E0%A4%BF',
    verification_status: 'verified',
  },
  {
    id: 'W008-AM002-3.3.181',
    word_id: 'W008',
    word: 'हरि',
    entry_id: 'AM002',
    source_name: 'Amarakosha',
    source_ref: '3.3.181',
    headword: 'हरिः',
    meaning_sa: 'सिंहः, वानरः, सूर्यः, अश्वः',
    meaning_en: 'Lion; monkey; sun; horse; tawny/green colour',
    example_sa: 'हरिः वने उच्चैः गर्जति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%B9%E0%A4%B0%E0%A4%BF',
    verification_status: 'verified',
  },
  {
    id: 'W008-WN001-3214',
    word_id: 'W008',
    word: 'हरि',
    entry_id: 'WN001',
    source_name: 'Sanskrit WordNet',
    source_ref: '3214',
    headword: 'हरिः',
    meaning_sa: 'मृगेन्द्रः वनराजः सिंहः।',
    meaning_en: 'Lion; king of beasts',
    example_sa: 'गुहायां सुप्तः हरिः गर्जति।',
    source_url: 'https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=13&query=%E0%A4%B9%E0%A4%B0%E0%A4%BF%E0%A4%83',
    verification_status: 'verified',
  },
  // W009 अर्थ
  {
    id: 'W009-AM001-3.3.89',
    word_id: 'W009',
    word: 'अर्थ',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '3.3.89',
    headword: 'अर्थः',
    meaning_sa: 'अभिधेयः, धनम्, प्रयोजनम्, वस्तु',
    meaning_en: 'Word meaning; wealth; purpose/aim; matter/object',
    example_sa: 'अस्य वाक्यस्य अर्थः स्पष्टः अस्ति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%85%E0%A4%B0%E0%A5%8D%E0%A4%A5',
    verification_status: 'verified',
  },
  {
    id: 'W009-WN001-6571',
    word_id: 'W009',
    word: 'अर्थ',
    entry_id: 'WN001',
    source_name: 'Sanskrit WordNet',
    source_ref: '6571',
    headword: 'अर्थः',
    meaning_sa: 'शब्दस्य वा वाक्यस्य वा बोध्यः भावः।',
    meaning_en: 'Semantic meaning or signification of a word/sentence',
    example_sa: 'अर्थः सन्दर्भे प्रकाशते।',
    source_url: 'https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=13&query=%E0%A4%85%E0%A4%B0%E0%A5%8D%E0%A4%A5%E0%A4%83',
    verification_status: 'verified',
  },
  // W010 धर्म
  {
    id: 'W010-AM001-3.3.132',
    word_id: 'W010',
    word: 'धर्म',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '3.3.132',
    headword: 'धर्मः',
    meaning_sa: 'पुण्यम्, स्वभावः, न्यायः, आचारः',
    meaning_en: 'Religious merit; intrinsic nature; duty; justice; custom',
    example_sa: 'अग्नेः धर्मः दाहकत्वम् अस्ति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%A7%E0%A4%B0%E0%A5%8D%E0%A4%AE',
    verification_status: 'verified',
  },
  {
    id: 'W010-WN001-4102',
    word_id: 'W010',
    word: 'धर्म',
    entry_id: 'WN001',
    source_name: 'Sanskrit WordNet',
    source_ref: '4102',
    headword: 'धर्मः',
    meaning_sa: 'मनुष्यस्य कर्तव्यम् सदाचारः च।',
    meaning_en: 'Moral duty, righteousness, or ethical conduct',
    example_sa: 'सत्यवचनं मानवस्य परमः धर्मः।',
    source_url: 'https://www.cfilt.iitb.ac.in/indowordnet/wordnet?langno=13&query=%E0%A4%A7%E0%A4%B0%E0%A5%8D%E0%A4%AE%E0%A4%83',
    verification_status: 'verified',
  },
  // W011 काल
  {
    id: 'W011-AM001-1.4.1',
    word_id: 'W011',
    word: 'काल',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '1.4.1',
    headword: 'कालः',
    meaning_sa: 'समयः, यमः, कृष्णवर्णः',
    meaning_en: 'Time; Death/Yama; black/dark colour',
    example_sa: 'कालः सर्वं पचति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%95%E0%A4%BE%E0%A4%B2',
    verification_status: 'verified',
  },
  // W012 गुण
  {
    id: 'W012-AM001-3.3.50',
    word_id: 'W012',
    word: 'गुण',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '3.3.50',
    headword: 'गुणः',
    meaning_sa: 'मौर्वी (ज्या), शौर्यादिः, सत्वादिः, रज्जुः',
    meaning_en: 'Bowstring; virtue/excellence; philosophical quality; strand/cord',
    example_sa: 'अर्जुनः धनुषः गुणम् आकर्षति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%97%E0%A5%81%E0%A4%A3',
    verification_status: 'verified',
  },
  // W013 फल
  {
    id: 'W013-AM001-3.3.196',
    word_id: 'W013',
    word: 'फल',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '3.3.196',
    headword: 'फलम्',
    meaning_sa: 'सस्यफलम्, परिणामः, बाणाग्रम्, लाभः',
    meaning_en: 'Tree fruit; result/consequence; blade/arrowhead; gain',
    example_sa: 'परिश्रमस्य फलं मधुरं भवति।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%AB%E0%A4%B2',
    verification_status: 'verified',
  },
  // W014 पद
  {
    id: 'W014-AM001-3.3.94',
    word_id: 'W014',
    word: 'पद',
    entry_id: 'AM001',
    source_name: 'Amarakosha',
    source_ref: '3.3.94',
    headword: 'पदम्',
    meaning_sa: 'पादाङ्कः, सुबन्ततिङन्तं शब्दः, स्थानम्, श्लोकपादः',
    meaning_en: 'Footstep/foot; inflected word; station/rank; verse quarter',
    example_sa: 'सुप्तिङन्तं पदं भण्यते।',
    source_url: 'https://sanskritkosha.com/?search=%E0%A4%AA%E0%A4%A6',
    verification_status: 'verified',
  },
];

export function loadInitialMeaningsFromCsv(): MeaningRecord[] {
  const csvPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/Sanskrit_Word_Dataset_Yask_Project.xlsx_-_Word_Entries_d85273c8.csv'
  );

  let csvMeanings: MeaningRecord[] = [];
  if (fs.existsSync(csvPath)) {
    const raw = fs.readFileSync(csvPath, 'utf-8');
    const parsed = validateAndParseCsvImport(raw);
    csvMeanings = parsed.previewMeanings;
  }

  return [...csvMeanings, ...SUPPLEMENTAL_MEANINGS];
}
