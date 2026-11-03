import express from 'express';
import * as zipitController from '../controller/zipit.controller.js';

const routerZipit = express.Router();

routerZipit.get('/health', zipitController.health);
routerZipit.get('/endpoint', zipitController.endpoint);

routerZipit.post('/lookup', zipitController.requireSpendlZipitKey, zipitController.lookup);
routerZipit.post(
  '/transaction',
  zipitController.requireSpendlZipitKey,
  zipitController.transaction,
);
routerZipit.post('/credit', zipitController.requireSpendlZipitKey, zipitController.transaction);

export default routerZipit;
