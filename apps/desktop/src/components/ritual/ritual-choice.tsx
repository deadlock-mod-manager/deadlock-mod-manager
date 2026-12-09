import {
  ToggleGroup,
  ToggleGroupItem,
} from "@deadlock-mods/ui/components/toggle-group";

type RitualChoiceOption<T extends string> = {
  value: T;
  label: string;
  /** Shown on hover; says why the option is off when it is. */
  hint?: string;
  disabled?: boolean;
};

/** One save setting: a label and its options, one of them picked. */
export const RitualChoice = <T extends string>({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: RitualChoiceOption<T>[];
  disabled: boolean;
  onChange: (value: T) => void;
}) => (
  <div className='flex items-center gap-2'>
    <span className='text-muted-foreground text-xs' id={id}>
      {label}
    </span>
    <ToggleGroup
      aria-labelledby={id}
      className='gap-0.5 rounded-md border p-0.5'
      disabled={disabled}
      onValueChange={(picked) => {
        const option = options.find((candidate) => candidate.value === picked);
        if (option) onChange(option.value);
      }}
      size='sm'
      type='single'
      value={value}>
      {options.map((option) => (
        <ToggleGroupItem
          className='h-7 whitespace-nowrap px-2 text-muted-foreground text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground'
          disabled={option.disabled}
          key={option.value}
          title={option.hint}
          value={option.value}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  </div>
);
