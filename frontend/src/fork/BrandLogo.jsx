// The logo on the entry screens, in place of components/BrandLogo.jsx (skin/plugin.js swaps the module).
import Icon from '../components/Icon.jsx'
import { APP_NAME } from './brand.js'

export const BrandMark = ({ height = 24, color = 'var(--label-3)', className, style }) => (
  <span className={className} aria-hidden="true" style={{ display: 'inline-flex', flex: 'none', fontSize: height, color, ...style }}>
    <Icon name="dumbbell" />
  </span>
)

export default function BrandLogo({ size = 34, as: Tag = 'span', className = '', style }) {
  return <Tag className={className} style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 6, fontSize: size, lineHeight: 1.15, ...style }}>
    <BrandMark height={size * 1.5} color="var(--acc-ink)" />
    <span>{APP_NAME}</span>
  </Tag>
}
