import { ConfigService } from '@nestjs/config';
import { crearAplicacion } from './serverless/app-factory';

async function bootstrap() {
  const app = await crearAplicacion();
  const config = app.get(ConfigService);
  const port = config.get<number>('PORT') ?? 3001;
  await app.listen(port);
}
void bootstrap();
