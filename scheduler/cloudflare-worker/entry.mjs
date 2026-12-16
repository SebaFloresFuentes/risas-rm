// Punto de entrada del Worker: solo el manejador por defecto. `dispatcher.mjs`
// exporta además constantes y funciones con nombre para las pruebas, y el runtime
// reciente (workerd) rechaza que un Worker exporte valores que no sean manejadores.
import worker from './dispatcher.mjs';

export default worker;
