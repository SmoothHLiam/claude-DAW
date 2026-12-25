// Messages between the window and the engine. Used by the worklet and by the main-thread fallback.

export function handle(e, m, reply) {
  switch (m.t) {
    case 'update': e.update(m); break;
    case 'play': e.play(m.from, m.pre); break;
    case 'stop': e.stop(); break;
    case 'locate': e.locate(m.beat); break;
    case 'on':
      e.noteOn(m.id, m.p, m.v);
      if (m.rec) reply({ t: 'rec', on: true, id: m.id, p: m.p, v: m.v, beat: e.pre > 0 ? -e.pre : e.pos, pre: e.pre > 0 });
      break;
    case 'off':
      e.noteOff(m.id, m.p);
      if (m.rec) reply({ t: 'rec', on: false, id: m.id, p: m.p, beat: e.pos });
      break;
    case 'pedal': e.pedal(m.id, m.on); break;
    case 'aud': e.audition(m.track, m.regions); break;
    case 'click': e.click = m.click; break;
    case 'panic': e.panic(); break;
    case 'tap': e.tapId = m.id; break;
  }
}
export function status(e, time, cpu) {
  let tap = null;
  if (e.tapId && e.tapN) {
    tap = e.tapBuf.slice(0, e.tapN);
    e.tapN = 0;
  }
  return { t: 's', time, pos: e.pos, pre: e.pre, playing: e.playing, m: e.meters(), cpu, tap, aud: !!e.aud };
}
