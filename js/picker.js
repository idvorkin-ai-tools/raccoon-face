// Choosing a picture for the paper puppet: pick, tap the eyes and the mouth, done.
// The picture lives in `picker.picture` and nowhere else, until Remove or the page closes.
import { Paper } from './paper.js';
import { People, cut, open } from './picture.js';
import { SAMPLES, sampleUrl } from './samples.js';

const $ = (id) => document.getElementById(id);
const ASK = ['Tap one eye', 'Tap the other eye', 'Tap the mouth'];
const NAMES = ['Eye', 'Eye', 'Mouth'];

/** What there is to know about a picture. */
const NOTHING = { picture: null, person: false, drawn: null, measured: null, marks: [] };

export class Picker {
  /** `made(puppet)` gets each new puppet. */
  constructor({ made }) {
    this.made = made;
    Object.assign(this, NOTHING);
    for (const [name, s] of Object.entries(SAMPLES)) {
      const b = document.createElement('button');
      b.dataset.sample = name;
      b.setAttribute('aria-label', `Try the ${s.name.toLowerCase()}`);
      const img = new Image();
      img.src = sampleUrl(name);
      img.alt = '';
      img.draggable = false;
      b.append(img);
      b.addEventListener('click', () => this.sample(name));
      $('samples').append(b);
    }
    $('choose').addEventListener('click', () => $('photo').click());
    $('photo').addEventListener('change', (e) => {
      const [file] = e.target.files;
      if (file) this.take(file);
      e.target.value = '';
    });
    $('pick-close').addEventListener('click', () => this.back());
    $('place-close').addEventListener('click', () => this.back());
    $('again').addEventListener('click', () => {
      this.marks = [];
      this.measured = null;
      this.drawMarks();
    });
    $('done').addEventListener('click', () => this.finish());
    this.listen($('frame'));
    addEventListener('resize', () => this.fit());
  }

  // ---- which screen: choose, place or none
  screen(name) {
    if (name) document.body.dataset.paper = name;
    else delete document.body.dataset.paper;
  }
  choose() {
    this.remember();
    this.trouble('');
    this.screen('choose');
  }
  adjust() {
    this.remember();
    this.place();
  }
  /** Cancel goes back to the picture there was. */
  remember() {
    const { picture, person, drawn, measured, marks } = this;
    this.before = { picture, person, drawn, measured, marks: [...marks] };
  }
  back() {
    Object.assign(this, this.before);
    this.screen(null);
  }
  trouble(text) {
    $('pick-trouble').textContent = text;
    $('pick-trouble').hidden = !text;
  }
  async busy(text, work) {
    $('pick').inert = $('place').inert = true;
    const button = document.body.dataset.paper === 'place' ? $('place-ask') : $('choose');
    const before = button.textContent;
    button.textContent = text;
    try {
      // let the words be painted before the page is busy
      await new Promise((ok) => setTimeout(ok, 60));
      return await work();
    } finally {
      button.textContent = before;
      $('pick').inert = $('place').inert = false;
    }
  }

  // ---- a picture
  async take(file) {
    this.trouble('');
    try {
      await this.busy('Looking at it…', async () => {
        const picture = await open(file);
        const people = await People.load();
        try {
          const { person, sure, spots } = await people.look(picture);
          Object.assign(this, { picture, person, drawn: null, measured: spots, marks: spots ? [...spots.eyes, spots.mouth] : [] });
          if (sure && spots) return this.build();
        } finally {
          people.close();
        }
        this.place();
      });
    } catch (err) {
      if (!err.told) console.error(err);
      this.screen('choose');
      this.trouble(err.told ? err.message : 'That picture did not work. Try another one.');
    }
  }
  async sample(name) {
    this.trouble('');
    try {
      await this.busy('Cutting it out…', async () => {
        const r = await fetch(sampleUrl(name));
        if (!r.ok) throw new Error(`${name}: ${r.status}`);
        const picture = await open(await r.blob());
        const k = picture.width / 800;
        const { eyes, mouth } = SAMPLES[name].spots;
        // drawn for this page, so nobody needs to look for a person in it
        Object.assign(this, { picture, person: false, drawn: name, measured: null, marks: [...eyes, mouth].map((p) => ({ x: p.x * k, y: p.y * k })) });
        this.build();
      });
    } catch (err) {
      console.error(err);
      this.trouble('That one did not load. Check the connection and try again.');
    }
  }

  /** All three marks are there: check once more that it is no person, then cut. */
  async finish() {
    try {
      await this.busy('Cutting it out…', async () => {
        if (!this.person && !this.drawn) {
          const people = await People.load();
          this.person = people.isPerson(this.picture, this.spots);
          people.close();
        }
        this.build();
      });
    } catch (err) {
      console.error(err);
      this.screen('choose');
      this.trouble('That picture did not work. Try another one.');
    }
  }
  get spots() {
    const [a, b, mouth] = this.marks;
    return { ...this.measured, eyes: [a, b], mouth };
  }
  build() {
    const puppet = new Paper(cut(this.picture, this.spots, this.person));
    this.before = null;
    this.screen(null);
    this.made(puppet);
  }

  /** Forget the picture. */
  remove() {
    if (this.picture) this.picture.width = this.picture.height = 0; // frees it at once, rather than at the next clean-up
    Object.assign(this, NOTHING, { before: null });
    $('shown').width = $('shown').height = 0;
  }

  // ---- marking the eyes and mouth
  place() {
    const c = $('shown');
    c.width = this.picture.width;
    c.height = this.picture.height;
    c.getContext('2d').drawImage(this.picture, 0, 0);
    this.screen('place');
    this.fit();
    this.drawMarks();
  }
  fit() {
    if (document.body.dataset.paper !== 'place') return;
    const room = $('table').getBoundingClientRect();
    const k = Math.min(room.width / this.picture.width, room.height / this.picture.height);
    $('frame').style.width = `${this.picture.width * k}px`;
    $('frame').style.height = `${this.picture.height * k}px`;
  }
  drawMarks() {
    $('frame').querySelectorAll('.mark').forEach((m) => m.remove());
    this.marks.forEach((p, i) => {
      const m = document.createElement('i');
      m.className = `mark ${i < 2 ? 'eye' : 'mouth'}`;
      m.title = NAMES[i];
      m.style.left = `${(p.x / this.picture.width) * 100}%`;
      m.style.top = `${(p.y / this.picture.height) * 100}%`;
      $('frame').append(m);
    });
    const all = this.marks.length === 3;
    $('place-ask').textContent = all ? 'Drag a mark if it is off' : ASK[this.marks.length];
    $('done').hidden = !all;
    $('again').hidden = !this.marks.length;
  }
  listen(frame) {
    let held = -1;
    const at = (e) => {
      const r = frame.getBoundingClientRect();
      const part = (v) => Math.min(1, Math.max(0, v));
      return { x: part((e.clientX - r.left) / r.width) * this.picture.width, y: part((e.clientY - r.top) / r.height) * this.picture.height };
    };
    const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    frame.addEventListener('pointerdown', (e) => {
      const p = at(e);
      const reach = (30 / frame.getBoundingClientRect().width) * this.picture.width;
      const near = this.marks.map((m) => far(m, p));
      const closest = near.indexOf(Math.min(...near));
      if (this.marks.length < 3) {
        if (near[closest] < reach / 3) return; // the same spot twice is a slip
        this.marks.push(p);
        this.drawMarks();
        // the third tap is the last one needed
        if (this.marks.length === 3) this.finish();
        return;
      }
      held = closest;
      frame.setPointerCapture(e.pointerId);
      this.move(held, p);
    });
    frame.addEventListener('pointermove', (e) => held >= 0 && this.move(held, at(e)));
    for (const end of ['pointerup', 'pointercancel']) frame.addEventListener(end, () => (held = -1));
  }
  move(i, p) {
    this.marks[i] = p;
    this.measured = null; // the tracker's sizes were for its own marks
    this.drawMarks();
  }
}
