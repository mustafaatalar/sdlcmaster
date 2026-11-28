const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

export function appendLesson(md, { date, who, context, rule }) {
  const base = md.replace(/\s+$/, '');
  const block = `### ${date} — ${oneLine(context)}\n- Kim: ${oneLine(who)}\n- Kural: ${oneLine(rule)}`;
  return `${base}${base ? '\n\n' : ''}${block}\n`;
}
