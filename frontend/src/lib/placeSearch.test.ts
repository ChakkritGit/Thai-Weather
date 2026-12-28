import { describe, expect, it } from 'vitest';
import type { Place } from './api';
import { PlaceAnswers, narrow, searchKey } from './placeSearch';

const place = (id: number, name_th: string, name_en: string): Place => ({
  id, name_th, name_en, lat: 15.8, lon: 102, kind: 'place',
  province_th: '', province_en: '', district_th: '', district_en: '',
});

const chaiyaphum = place(1611407, 'ชัยภูมิ', 'Chaiyaphum');
const siChaiyaphum = place(2, 'บ้านศรีชัยภูมิ', 'Ban Si Chaiyaphum');
const chaiya = place(3, 'ไชยา', 'Chaiya');

describe('place search keys', () => {
  it('folds case, accents and separators like the API but keeps Thai marks', () => {
    expect(searchKey('  Chiang-Mai ')).toBe('chiangmai');
    expect(searchKey('Zimmé')).toBe('zimme');
    expect(searchKey('ชัยภูมิ')).toBe('ชัยภูมิ');
    expect(searchKey('กำแพงเพชร')).not.toBe(searchKey('กแพงเพชร'));
  });
});

describe('remembered answers', () => {
  it('answers the same query again, however it is spelled', () => {
    const answers = new PlaceAnswers();
    answers.set('Chaiyaphum', [chaiyaphum]);
    expect(answers.get('CHAIYAPHUM ')).toEqual([chaiyaphum]);
    expect(answers.peek('chai yaphum')).toEqual([chaiyaphum]);
    expect(answers.get('chaiya')).toBeUndefined();
  });

  it('keeps a bounded number and drops the least recently used', () => {
    const answers = new PlaceAnswers(2);
    answers.set('aa', []);
    answers.set('bb', []);
    answers.get('aa');
    answers.set('cc', []);
    expect(answers.peek('aa')).toEqual([]);
    expect(answers.peek('bb')).toBeUndefined();
    expect(answers.peek('cc')).toEqual([]);
  });
});

describe('places kept on screen while a longer query loads', () => {
  const shown = { query: 'ชัย', places: [chaiyaphum, siChaiyaphum, chaiya] };

  it('keeps only those whose name still contains the query, in order', () => {
    expect(narrow(shown, 'ชัยภู')).toEqual([chaiyaphum, siChaiyaphum]);
    expect(narrow({ query: 'chai', places: [chaiyaphum, chaiya] }, 'Chaiyap')).toEqual([chaiyaphum]);
  });

  it('shows nothing when the query no longer extends what is shown', () => {
    expect(narrow(shown, 'ชั')).toEqual([]);
    expect(narrow(shown, 'เชียง')).toEqual([]);
    expect(narrow(null, 'ชัยภูมิ')).toEqual([]);
    expect(narrow({ query: 'x', places: [chaiyaphum] }, 'xchai')).toEqual([]);
  });
});
