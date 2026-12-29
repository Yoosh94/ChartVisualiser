// What a finger grabs a price level by: a marked tab at the right end of its line.

export default function LevelTab({ name, color }: { name: string; color: string }) {
  return (
    <span style={{
      display: 'block', margin: '4px 2px', height: 16, lineHeight: '16px', borderRadius: 8, textAlign: 'center',
      background: color, color: '#000', fontSize: 10, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden',
    }}>
      ↕ {name}
    </span>
  );
}
