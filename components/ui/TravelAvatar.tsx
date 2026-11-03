import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';

/** Colourful, location-inspired placeholders for the Travel Rolodex.
 * Scenes are bundled SVGs, so avatars work offline and at any screen density.
 */
export const TRAVEL_AVATARS = [
  { id: 'alpine', label: 'Alpine peaks' },
  { id: 'pyramids', label: 'Desert pyramids' },
  { id: 'paris', label: 'Paris' },
  { id: 'great-wall', label: 'Great Wall' },
  { id: 'safari', label: 'Safari sunset' },
  { id: 'aurora', label: 'Northern lights' },
  { id: 'coast', label: 'Island coast' },
  { id: 'taj-mahal', label: 'Taj Mahal' },
  { id: 'rio', label: 'Rio de Janeiro' },
  { id: 'japan', label: 'Mount Fuji' },
  { id: 'balloons', label: 'Hot air balloon' },
  { id: 'globe', label: 'The world' },
] as const;

export type TravelAvatarId = (typeof TRAVEL_AVATARS)[number]['id'];

export function isTravelAvatarId(id: string | undefined): id is TravelAvatarId {
  return TRAVEL_AVATARS.some(item => item.id === id);
}

// Each scene uses a 100×100 viewport. The circular crop is applied by the View
// rather than by an SVG mask, avoiding shared clip-path IDs in contact lists.
const SCENES: Record<TravelAvatarId, string> = {
  alpine:
    '<rect width="100" height="100" fill="#79c7ed"/>' +
    '<circle cx="76" cy="21" r="12" fill="#b7e7f7"/>' +
    '<path d="M0 65 27 29 41 49 62 13 100 66V100H0Z" fill="#397cac"/>' +
    '<path d="m12 49 15-20 14 20-11-7-7 6-5-5ZM45 40 62 13l21 30-16-7-7 5-6-8Z" fill="#fff"/>' +
    '<path d="M0 77 27 51 46 65 68 37 100 71v29H0Z" fill="#255881"/>' +
    '<path d="M0 89 20 79 29 84 42 70 65 87 80 71 100 86v14H0Z" fill="#173d62"/>' +
    '<path d="M7 88V65m-9 17 9-12 9 12-9-5-9 5M26 96V73m-9 17 9-12 9 12-9-5-9 5M85 96V65m-10 20 10-14 10 14-10-5-10 5" fill="#0b3752" stroke="#0b3752" stroke-width="3"/>',
  pyramids:
    '<rect width="100" height="100" fill="#ffb45a"/>' +
    '<circle cx="76" cy="27" r="17" fill="#ffe6a0"/>' +
    '<path d="M0 63Q19 52 37 61T70 57T100 62V100H0Z" fill="#e99b3e"/>' +
    '<path d="m11 74 29-42 29 42Z" fill="#af6535"/><path d="m40 32 29 42H40Z" fill="#e69d55"/>' +
    '<path d="m38 78 34-55 31 55Z" fill="#b46b37"/><path d="m72 23 31 55H72Z" fill="#e9a453"/>' +
    '<path d="M0 86Q24 77 47 85T100 83V100H0Z" fill="#f7b355"/>' +
    '<path d="M0 96q22-12 50-2t50-6v12H0Z" fill="#df8436"/>',
  paris:
    '<rect width="100" height="100" fill="#e6a6d6"/>' +
    '<circle cx="76" cy="35" r="17" fill="#ffe3c0"/>' +
    '<path d="M0 57Q20 44 37 53T78 52T100 52V100H0Z" fill="#f4b8c1"/>' +
    '<path d="M0 79h17v-8h9v10h14v-9h12v10h15v-9h13v7h20v20H0Z" fill="#7991b5"/>' +
    '<path d="M50 10 48 19 45 33 36 77 28 88h44L64 77 55 33 52 19ZM40 72h20l-4-15H44ZM45 52h10l-2-13h-6Z" fill="#2b416b"/>' +
    '<path d="M43 32h14M39 61h22M34 78h32M46 20h8" stroke="#2b416b" stroke-width="3"/>' +
    '<path d="M0 89q18-15 35-8t35 2q18-7 30 6v11H0Z" fill="#1d716e"/>',
  'great-wall':
    '<rect width="100" height="100" fill="#8ad1ee"/>' +
    '<path d="M0 51 28 25 44 36 65 23l35 21v56H0Z" fill="#5894a0"/>' +
    '<path d="M0 62 23 43l22 9 24-19 31 17v50H0Z" fill="#277779"/>' +
    '<path d="M0 83 21 63l30 6 17-21 32 8v44H0Z" fill="#185b5b"/>' +
    '<path d="M17 100 36 77 64 68 74 48 96 43 100 52 78 58 71 77 43 85 32 100Z" fill="#e1ac69"/>' +
    '<path d="m36 77 7 8m21-17 7 9m3-29 4 10" stroke="#8b6948" stroke-width="3"/>' +
    '<path d="M72 43h16v17H72Z M17 80h17v17H17Z" fill="#c99253"/>' +
    '<path d="M69 42h22v5H69ZM14 79h23v5H14Z" fill="#a57441"/>',
  safari:
    '<rect width="100" height="100" fill="#f9ac56"/>' +
    '<circle cx="73" cy="57" r="23" fill="#ffcf78"/>' +
    '<path d="M0 78 24 69 44 76 72 65 100 74v26H0Z" fill="#db7b34"/>' +
    '<path d="M0 89Q30 77 50 88T100 85v15H0Z" fill="#9b512f"/>' +
    '<path d="M30 86 34 52 26 44 31 41 38 48 44 39 49 41 40 54 42 86Z" fill="#543b2d"/>' +
    '<path d="M8 42q1-12 16-12 6-13 20-7 8-9 16 0 14 1 14 12-12 10-27 6-12 9-25 5-8 5-14-4Z" fill="#543b2d"/>' +
    '<path d="M70 89V72l-4-5 4-3 5 5 7-2-1 8-5 1v13h-2v-10h-2v10Z" fill="#563c2a"/>' +
    '<path d="M0 95l7-6 5 7 7-8 7 8 10-7 7 8 7-8 6 7 9-7 9 7 8-7 8 7 7-7v13H0Z" fill="#713f2a"/>',
  aurora:
    '<rect width="100" height="100" fill="#0b2b63"/>' +
    '<path d="M0 0h100v44Q75 32 51 48T0 60Z" fill="#174176"/>' +
    '<path d="M0 5Q35 18 57 8T100 6V21Q65 17 46 34T0 41Z" fill="#42d2aa"/>' +
    '<path d="M0 13Q29 29 49 23T100 15v10Q64 26 42 40T0 46Z" fill="#198f9a"/>' +
    '<path d="M0 45Q40 52 59 39T100 37v10Q66 46 44 59T0 59Z" fill="#39caa0"/>' +
    '<path d="m12 19 2 2-2 2-2-2Zm51 9 2 2-2 2-2-2Zm20-16 2 2-2 2-2-2Z" fill="#e5f9fd"/>' +
    '<path d="M0 84 35 60 53 72 68 54 100 77v23H0Z" fill="#5e9bc4"/>' +
    '<path d="M0 92 30 77 48 85 67 72 100 87v13H0Z" fill="#10375e"/>' +
    '<path d="M13 100V64m-10 23 10-16 10 16-10-5-10 5M34 100V75m-9 19 9-12 9 12-9-4-9 4M84 100V70m-12 22 12-15 12 15-12-5-12 5" fill="#052a46" stroke="#052a46" stroke-width="3"/>',
  coast:
    '<rect width="100" height="100" fill="#63c4ee"/>' +
    '<path d="M0 56Q35 54 57 58T100 56V100H0Z" fill="#28b8c9"/>' +
    '<path d="M0 70Q26 65 49 69T100 70v30H0Z" fill="#1d98bd"/>' +
    '<path d="M31 64 60 45 78 50 100 43v22Z" fill="#488e8a"/>' +
    '<path d="M0 88Q37 69 66 82T100 79v21H0Z" fill="#ffe0a2"/>' +
    '<path d="M0 99Q24 78 48 83T92 96v4H0Z" fill="#f9c77f"/>' +
    '<path d="M20 89Q26 52 15 19" fill="none" stroke="#244f45" stroke-width="7"/>' +
    '<path d="M16 26Q2 12-1 26 9 27 16 31ZM16 26Q22 5 42 14 28 21 16 31ZM15 28Q34 27 42 45 25 40 15 31ZM16 28Q-1 38 0 53 11 44 17 32Z" fill="#176b5b"/>' +
    '<circle cx="85" cy="28" r="9" fill="#e1f8fd"/>',
  'taj-mahal':
    '<rect width="100" height="100" fill="#d9c9f0"/>' +
    '<circle cx="75" cy="26" r="13" fill="#fff0d4"/>' +
    '<path d="M0 73h100v27H0Z" fill="#93b58e"/>' +
    '<path d="M27 58h46v31H27Z" fill="#f7f0e7"/><path d="M32 53Q34 32 50 25q16 7 18 28Z" fill="#f4eddf"/>' +
    '<path d="M47 20h6v6h-6Z" fill="#f4eddf"/><path d="M48 16h4v6h-4Z" fill="#f4eddf"/>' +
    '<path d="M40 89V71q10-19 20 0v18Z" fill="#819bad"/>' +
    '<path d="M32 85V67q7-11 13 0v18ZM56 85V67q7-11 13 0v18Z" fill="#c3d5db"/>' +
    '<path d="M13 43h7v46h-7ZM80 43h7v46h-7Z" fill="#f5eee2"/>' +
    '<path d="M11 43q5-17 11 0ZM78 43q5-17 11 0Z" fill="#f5eee2"/>' +
    '<path d="M48 89h4l12 11H36Z" fill="#6db6ca"/>' +
    '<path d="M0 92h100v8H0Z" fill="#d4d9bd"/>',
  rio:
    '<rect width="100" height="100" fill="#8cd0ec"/>' +
    '<path d="M0 65Q18 46 31 55T57 52T100 53V100H0Z" fill="#68b2d3"/>' +
    '<path d="M0 80Q19 62 39 70T70 63T100 68V100H0Z" fill="#327e9d"/>' +
    '<path d="M0 100 35 79 52 45 65 70 91 77 100 100Z" fill="#255e68"/>' +
    '<path d="M52 31v24M36 38h32" stroke="#d9e7e2" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M48 32h8v22h-8ZM35 36h34v6H35Z" fill="#d9e7e2"/>' +
    '<circle cx="52" cy="26" r="6" fill="#d9e7e2"/>' +
    '<path d="M0 98q18-16 39-9 20-12 36-2 12-8 25 0v13H0Z" fill="#1e6d5b"/>',
  japan:
    '<rect width="100" height="100" fill="#a5b9ef"/>' +
    '<circle cx="73" cy="26" r="13" fill="#ffdfd5"/>' +
    '<path d="M0 72 42 19 79 75v25H0Z" fill="#76a7c9"/>' +
    '<path d="m24 42 18-23 17 23-13-6-5 5-6-6Z" fill="#fff"/>' +
    '<path d="M0 80 31 67 55 76 72 61 100 74v26H0Z" fill="#5685b3"/>' +
    '<path d="M60 88V51h35v37Z" fill="#a43f43"/>' +
    '<path d="M59 50h37l-7-6H66ZM55 65h45l-8-6H63ZM55 81h45l-8-6H63Z" fill="#203c68"/>' +
    '<path d="M66 51h6v37h-6m15-37h6v37h-6" stroke="#f3af8d" stroke-width="2"/>' +
    '<path d="M15 100Q20 65 7 42" fill="none" stroke="#63475c" stroke-width="4"/>' +
    '<circle cx="9" cy="48" r="8" fill="#ffb5cf"/><circle cx="21" cy="66" r="9" fill="#f5a4c6"/><circle cx="5" cy="76" r="8" fill="#ffc6d9"/><circle cx="31" cy="82" r="7" fill="#ffc6d9"/>',
  balloons:
    '<rect width="100" height="100" fill="#efb3b9"/>' +
    '<circle cx="79" cy="41" r="22" fill="#ffe3b1"/>' +
    '<path d="M0 80 15 56 27 82 41 59 54 80 75 62 100 76v24H0Z" fill="#b18480"/>' +
    '<path d="M0 93 16 72 27 91 42 74 61 100H0Z" fill="#936b72"/>' +
    '<path d="M0 100 35 88 63 93 100 83v17H0Z" fill="#d99a73"/>' +
    '<path d="M51 19c-20-1-25 30-7 42l7 5 7-5c18-12 13-43-7-42Z" fill="#824f73"/>' +
    '<path d="M51 19c-10 0-12 32-6 43l6 4 6-4c6-11 4-43-6-43Z" fill="#ad627b"/>' +
    '<path d="m46 63 3 9h4l3-9" fill="none" stroke="#6d4a54" stroke-width="2"/>' +
    '<path d="M45 72h12v6H45Z" fill="#754853"/>',
  globe:
    '<rect width="100" height="100" fill="#1674aa"/>' +
    '<circle cx="50" cy="50" r="52" fill="#147caf"/>' +
    '<path d="M0 20 12 15 24 20 30 12 40 15 34 27 19 30 13 45 3 41ZM38 46l-8 10 9 11-3 13 10 18 8-13-1-17 12-15-8-9ZM54 14l17-8 27 12-8 20-18 1-8 17-10-9-17-2-4-14Z" fill="#97c966"/>' +
    '<path d="M68 60 85 57l15 11v26L82 90l-7-13Z" fill="#97c966"/>' +
    '<path d="m13 16 9 4m-3 10 10-2m38-13 12 6m-7 16 11-3" stroke="#b6d87b" stroke-width="3" stroke-linecap="round"/>',
};

export function TravelAvatar({ variant, size = 44 }: {
  variant: TravelAvatarId; size?: number;
}) {
  const xml = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    SCENES[variant] + '</svg>';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
}
