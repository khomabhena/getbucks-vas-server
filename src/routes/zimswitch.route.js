import express from 'express';
import * as zimswitchController from '../controller/zimswitch.controller.js';
import { requireH5Token } from '../middleware/h5Auth.js';

const routerZimswitch = express.Router();

routerZimswitch.use(requireH5Token('zipit'));
routerZimswitch.post('/lookup', zimswitchController.lookup);
routerZimswitch.post('/transfer', zimswitchController.transfer);

export default routerZimswitch;
