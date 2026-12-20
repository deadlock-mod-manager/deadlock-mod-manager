import { type Icon, IconBase, type IconWeight } from "@phosphor-icons/react";
import { forwardRef, type ReactElement } from "react";

const BOXES = [
  { x: 84, y: 36, width: 88, height: 76, tape: 128 },
  { x: 32, y: 132, width: 88, height: 84, tape: 76 },
  { x: 136, y: 132, width: 88, height: 84, tape: 180 },
];

const outline = (strokeWidth: number) => (
  <g
    fill='none'
    stroke='currentColor'
    strokeLinecap='round'
    strokeLinejoin='round'
    strokeWidth={strokeWidth}>
    {BOXES.map((box) => (
      <g key={box.tape}>
        <rect
          height={box.height}
          rx={10}
          width={box.width}
          x={box.x}
          y={box.y}
        />
        <line x1={box.tape} x2={box.tape} y1={box.y} y2={box.y + 26} />
      </g>
    ))}
  </g>
);

const weights = new Map<IconWeight, ReactElement>([
  ["thin", outline(8)],
  ["light", outline(12)],
  ["regular", outline(16)],
  ["bold", outline(24)],
  [
    "fill",
    <g key='fill'>
      {BOXES.map((box) => (
        <rect
          fill='currentColor'
          height={box.height}
          key={box.tape}
          rx={10}
          width={box.width}
          x={box.x}
          y={box.y}
        />
      ))}
    </g>,
  ],
  [
    "duotone",
    <>
      <g fill='currentColor' opacity={0.2}>
        {BOXES.map((box) => (
          <rect
            height={box.height}
            key={box.tape}
            rx={10}
            width={box.width}
            x={box.x}
            y={box.y}
          />
        ))}
      </g>
      {outline(16)}
    </>,
  ],
]);

/** A stack of packages for mod sources, drawn on Phosphor's 256 grid. */
export const StackedPackagesIcon: Icon = forwardRef((props, ref) => (
  <IconBase ref={ref} {...props} weights={weights} />
));
StackedPackagesIcon.displayName = "StackedPackagesIcon";
