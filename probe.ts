import { resolveDishPhotoClient } from './src/utils/dishPhotoResolver';
for (const n of ['بيتزا مارجريتا','فطيرة سكر ولبن','كريب بطاطس','برجر ميكس تشيز','شرقي بالجمبري','طبق ميكس كرسبي','بطاطس رانش','اي نوع صوص','شيء غريب جدا']) {
  const u = resolveDishPhotoClient(n, '');
  console.log(n, '=>', u ? u.slice(0, 100) : '(empty)');
}
