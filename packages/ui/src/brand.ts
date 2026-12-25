import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PRODUCT_NAME } from '@besalock/core';
import { Logo } from './logo.ts';

/** Logo and name of the product. */
@Component({
  selector: 'bl-brand',
  imports: [Logo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex items-center gap-2.5 text-xl font-bold' },
  template: `<bl-logo [size]="40" />{{ name }}`,
})
export class Brand {
  protected readonly name = PRODUCT_NAME;
}
