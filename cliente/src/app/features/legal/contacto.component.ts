import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CampoPrestador, PrestadorLegalService } from '../../core/legal/prestador.service';
import { SeoService } from '../../core/services/seo.service';
import { SiteFooterComponent } from '../landing/sections/site-footer.component';
import { EncabezadoPublicoComponent } from './encabezado-publico.component';

@Component({
  selector: 'app-contacto',
  imports: [RouterLink, EncabezadoPublicoComponent, SiteFooterComponent],
  templateUrl: './contacto.component.html',
  styleUrl: './contacto.component.scss',
})
export class ContactoComponent {
  private readonly seo = inject(SeoService);

  private readonly prestador = inject(PrestadorLegalService);
  readonly borrador = () => !this.prestador.completo();

  /** Valor configurado o null si falta. */
  dato(campo: CampoPrestador): string | null {
    return this.prestador.valor(campo);
  }

  pendiente(campo: CampoPrestador): string {
    return this.prestador.pendiente(campo);
  }

  constructor() {
    this.seo.setPagina({
      titulo: 'Contacto | Gestock',
      descripcion:
        'Canales de Gestock para soporte, privacidad, seguridad y ejercicio de derechos sobre datos personales.',
      ruta: '/contacto',
    });
    this.prestador.cargar().subscribe();
  }
}
