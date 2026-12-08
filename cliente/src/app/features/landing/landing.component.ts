import { Component, inject } from '@angular/core';
import { SeoService } from '../../core/services/seo.service';
import { LandingNavComponent } from './sections/landing-nav.component';
import { LandingHeroComponent } from './sections/landing-hero.component';
import { CintaCapacidadesComponent } from './sections/cinta-capacidades.component';
import { ParaQuienComponent } from './sections/para-quien.component';
import { CaracteristicasComponent } from './sections/caracteristicas.component';
import { ModulosComponent } from './sections/modulos.component';
import { VistaPreviaComponent } from './sections/vista-previa.component';
import { ComoFuncionaComponent } from './sections/como-funciona.component';
import { SeguridadComponent } from './sections/seguridad.component';
import { PlanesComponent } from './sections/planes.component';
import { FaqComponent } from './sections/faq.component';
import { CtaFinalComponent } from './sections/cta-final.component';
import { SiteFooterComponent } from './sections/site-footer.component';
import { PLANES } from './landing.data';

@Component({
  selector: 'app-landing',
  imports: [
    LandingNavComponent,
    LandingHeroComponent,
    CintaCapacidadesComponent,
    ParaQuienComponent,
    CaracteristicasComponent,
    ModulosComponent,
    VistaPreviaComponent,
    ComoFuncionaComponent,
    SeguridadComponent,
    PlanesComponent,
    FaqComponent,
    CtaFinalComponent,
    SiteFooterComponent,
  ],
  template: `
    <div class="brand-page landing-page">
      <a class="brand-skip-link" href="#contenido">Saltar al contenido</a>
      <app-landing-nav />

      <main id="contenido" class="landing" tabindex="-1">
        <app-landing-hero />
        <app-cinta-capacidades />

      <app-para-quien id="para-quien" />

      <app-caracteristicas id="caracteristicas" />

      <app-modulos id="modulos" />

      <app-vista-previa id="vista-previa" />

      <app-como-funciona id="como-funciona" />

      <app-seguridad id="seguridad" />

      <app-planes id="planes" />

      <app-faq id="preguntas" />

      <app-cta-final />
    </main>

    <app-site-footer />
    </div>
  `,
  styleUrl: './landing.component.scss',
})
export class LandingComponent {
  private readonly seo = inject(SeoService);

  constructor() {
    this.seo.setPagina({
      titulo: 'Gestock | Inventario inteligente para tu empresa',
      descripcion:
        'Inventario general para empresas: productos, bodegas, entradas, salidas, cargues y producción con trazabilidad, alertas y un asistente de IA que explica tus datos.',
      ruta: '/',
    });

    this.seo.setDatosEstructurados({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Gestock',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      inLanguage: 'es-CO',
      description:
        'Plataforma de inventario general multiempresa con bodegas, cargues, producción, alertas por correo, verificación en dos pasos y asistente de IA.',
      offers: PLANES.map((plan) => ({
        '@type': 'Offer',
        name: plan.nombre,
        price: String(plan.precioMensual),
        priceCurrency: 'COP',
        url: this.seo.url('/registro'),
      })),
    });
  }
}
