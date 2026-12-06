import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { MarioService, marioAllowed } from '../services/mario.service.js';
import { sendControllerError } from '../controllers/controllerError.js';
const router=Router();router.use(authenticate);
router.get('/access',async(req,res)=>{try{res.set('Cache-Control','no-store').json({allowed:await marioAllowed(req.user,req.businessUnit)});}catch(e){sendControllerError(res,e);}});
router.get('/',async(req,res)=>{try{res.set('Cache-Control','no-store').json(await MarioService.list(req.user,req.businessUnit,req.query));}catch(e){sendControllerError(res,e);}});
for(const method of ['post','put','delete']) router[method](method==='post'?'/':'/:id',async(req,res)=>{try{res.json(await MarioService.save(req.user,req.businessUnit,req.body,req.params.id,method==='delete'));}catch(e){sendControllerError(res,e);}});
export default router;
