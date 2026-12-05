import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BrandIconComponent } from '../../../shared/brand-icon.component';
import { RevealDirective } from '../../../shared/directives/reveal.directive';
import { DecorLeavesComponent } from './decor-leaves.component';
import { ContadorDirective } from '../../../shared/directives/contador.directive';

@Component({
  selector: 'app-landing-hero',
  imports: [RouterLink, BrandIconComponent, RevealDirective, DecorLeavesComponent, ContadorDirective],
  template: `
    <section class="landing-hero" aria-labelledby="hero-title">
      <div class="hero__aurora" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="hero__leaves" aria-hidden="true">
        <app-decor-leaves />
      </div>

      <div class="brand-container hero__grid">
        <div class="hero__copy">
          <span class="brand-badge hero__badge">
            <app-brand-icon name="spark" class="brand-icon" />
            Inventario multiempresa en la nube
          </span>

          <h1 id="hero-title" class="hero__title">
            Tu inventario, <span>en orden.</span> Tu operación, bajo control.
          </h1>

          <p class="hero__lead">
            Productos, bodegas, entradas, salidas, cargues y producción en una
            sola plataforma, con alertas en tiempo real y un asistente de IA que
            te explica tus números. Empieza en blanco y configúralo a tu medida.
          </p>

          <div class="hero__actions">
            <a class="brand-btn brand-btn--primary brand-btn--lg" routerLink="/registro">
              Crear cuenta
              <app-brand-icon name="arrow" class="brand-icon" />
            </a>
            <a class="brand-btn brand-btn--secondary brand-btn--lg" href="#como-funciona">
              Ver cómo funciona
            </a>
          </div>

          <ul class="hero__checks" aria-label="Características de la plataforma">
            <li><app-brand-icon name="check" class="brand-icon" /> Asistente de IA incluido</li>
            <li><app-brand-icon name="check" class="brand-icon" /> Acceso en dos pasos</li>
            <li><app-brand-icon name="check" class="brand-icon" /> Alertas en app y correo</li>
          </ul>
        </div>

        <div
          class="hero__visual"
          appReveal
          [retraso]="140"
          role="img"
          aria-label="Vista previa de ejemplo del panel de Gestock: productos, movimientos y bodegas."
        >
          <div class="app-window">
            <div class="app-window__bar">
              <span class="app-window__dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <span class="app-window__path">gestock / panel</span>
              <span class="app-window__live"><i></i> En vivo</span>
              <span class="app-window__demo">Datos de ejemplo</span>
            </div>

            <div class="app-window__body">
              <aside class="app-side" aria-hidden="true">
                <svg class="app-side__mark" viewBox="0 0 64 64" aria-hidden="true">
                  <rect class="mark-tile" width="64" height="64" rx="16" />
                  <path class="mark-cara mark-cara--izq" d="M16.4 24 32 33v18l-15.6-9z" />
                  <path class="mark-cara mark-cara--der" d="M32 33l15.6-9v18L32 51z" />
                  <path class="mark-cara mark-cara--sup" d="M32 15l15.6 9L32 33l-15.6-9z" />
                </svg>
                <span class="app-side__item app-side__item--active"><app-brand-icon name="chart" class="brand-icon" /> Resumen</span>
                <span class="app-side__item"><app-brand-icon name="box" class="brand-icon" /> Inventario</span>
                <span class="app-side__item"><app-brand-icon name="truck" class="brand-icon" /> Cargues</span>
                <span class="app-side__item"><app-brand-icon name="factory" class="brand-icon" /> Producción</span>
                <span class="app-side__item"><app-brand-icon name="spark" class="brand-icon" /> Asistente IA</span>
              </aside>

              <div class="app-main">
                <div class="app-main__head">
                  <div>
                    <span class="app-main__eyebrow">Operación de hoy</span>
                    <strong>Todo a la vista</strong>
                  </div>
                  <span class="app-main__period">{{ mes }}</span>
                </div>

                <div class="app-kpis">
                  <div class="app-kpi">
                    <span class="app-kpi__icon app-kpi__icon--olive"><app-brand-icon name="box" class="brand-icon" /></span>
                    <strong [appContador]="248">248</strong>
                    <span>Productos</span>
                  </div>
                  <div class="app-kpi">
                    <span class="app-kpi__icon app-kpi__icon--ochre"><app-brand-icon name="refresh" class="brand-icon" /></span>
                    <strong [appContador]="32">32</strong>
                    <span>Movimientos</span>
                  </div>
                  <div class="app-kpi">
                    <span class="app-kpi__icon app-kpi__icon--info"><app-brand-icon name="warning" class="brand-icon" /></span>
                    <strong [appContador]="5">5</strong>
                    <span>Alertas</span>
                  </div>
                </div>

                <div class="app-list">
                  <div class="app-row">
                    <span class="app-row__avatar">BP</span>
                    <div class="app-row__copy">
                      <strong>Bodega principal</strong>
                      <span>Inventario · 1.240 unidades</span>
                    </div>
                    <span class="app-status app-status--olive">Al día</span>
                  </div>
                  <div class="app-row">
                    <span class="app-row__avatar">OP</span>
                    <div class="app-row__copy">
                      <strong>Orden de producción</strong>
                      <span>Producción · 240 unidades</span>
                    </div>
                    <span class="app-status app-status--ochre">En proceso</span>
                  </div>
                  <div class="app-row">
                    <span class="app-row__avatar">CR</span>
                    <div class="app-row__copy">
                      <strong>Cargue a ruta norte</strong>
                      <span>Cargues · 2 bodegas</span>
                    </div>
                    <span class="app-status app-status--info">Confirmado</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="hero__flotante hero__flotante--ia" aria-hidden="true">
            <span class="hero__flotante-icono"><app-brand-icon name="spark" class="brand-icon" /></span>
            <div>
              <strong>Asistente Gestock</strong>
              <span class="hero__escribiendo">Repón 120 u. del Producto B: quedan 4 días de stock.</span>
            </div>
          </div>
          <div class="hero__flotante hero__flotante--alerta" aria-hidden="true">
            <span class="hero__flotante-icono hero__flotante-icono--alerta"><app-brand-icon name="bell" class="brand-icon" /></span>
            <div>
              <strong>Stock bajo</strong>
              <span>Aviso enviado a tu correo</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  `,
  styleUrl: './landing-hero.component.scss',
})
export class LandingHeroComponent {
  /** Mes actual para que la vista previa no se vea desactualizada. */
  readonly mes = new Intl.DateTimeFormat('es-CO', { month: 'long' })
    .format(new Date())
    .replace(/^./, (letra) => letra.toUpperCase());
}
