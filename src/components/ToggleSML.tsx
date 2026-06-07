export type GridSize = 'S' | 'M' | 'L';

interface ToggleSMLProps {
  value: GridSize;
  onChange: (size: GridSize) => void;
}

const sizes: { key: GridSize; label: string }[] = [
  { key: 'S', label: 'P' },
  { key: 'M', label: 'M' },
  { key: 'L', label: 'G' },
];

const ToggleSML = ({ value, onChange }: ToggleSMLProps) => {
  return (
    <div className="flex items-center gap-8">
      {sizes.map((size) => (
        <button
          key={size.key}
          onClick={() => onChange(size.key)}
          className={`text-[10px] md:text-[11px] font-black tracking-[0.5em] transition-all duration-500 uppercase ${
            value === size.key
              ? 'text-white opacity-100 scale-125'
              : 'text-white/20 hover:text-white/60'
          }`}
          aria-label={`Grid ${size.label}`}
        >
          {size.label}
        </button>
      ))}
    </div>
  );
};

export default ToggleSML;
