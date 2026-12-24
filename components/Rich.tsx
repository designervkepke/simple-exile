import { Fragment } from 'react';

/** [Id|Text] and [Text]: keyword markup in GGG's data */
export default function Rich({ text }: { text: string }) {
  return text.split(/(\[[^\]]+\])/).map((part, i) =>
    part.startsWith('[') ? <em key={i}>{part.slice(1, -1).split('|').pop()}</em> : <Fragment key={i}>{part}</Fragment>);
}
